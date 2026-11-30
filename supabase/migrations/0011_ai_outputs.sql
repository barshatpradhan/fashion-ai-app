-- Everything an AI made lives in one place, apart from what users made themselves.
--   public.ai_outputs  one row per AI result, never edited: the garment reading (Gemini), guide text (Gemini)
--                      and Concept images (OpenAI or Gemini), each with provider, model and version.
--   ai-images bucket   the Concept image files. Private; users can only read their own folder, and only the
--                      server (service role) writes. User photos stay in the garments bucket.
-- scans and guides point at their current output (vision_output_id, guide_output_id, image_output_id); a
-- regenerated guide or Concept adds a new row, so earlier AI output is kept as history.
--
-- The old columns (scans.vision_json/model_name/model_version, guides.body/after_image_path/image_provider)
-- stay until 0012, so the app version still running keeps working while this one deploys. Run
-- `npm run move:ai-images` after this file to move existing Concept files into the new bucket.

-- -------------------------------------------------------------- ai_outputs
create table if not exists public.ai_outputs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  scan_id uuid not null references public.scans (id) on delete cascade,
  kb_entry_id uuid references public.kb_entries (id) on delete set null,
  kind text not null check (kind in ('vision', 'guide', 'concept_image')),
  provider text not null check (provider in ('gemini', 'openai')),
  model text,
  version text,
  output jsonb,
  image_path text,
  created_at timestamptz not null default now(),
  constraint ai_outputs_shape check (
    case kind when 'concept_image' then image_path is not null and output is null
              else output is not null and image_path is null end
  )
);
create index if not exists ai_outputs_scan_idx on public.ai_outputs (scan_id, kind, created_at desc);
create index if not exists ai_outputs_user_idx on public.ai_outputs (user_id, created_at desc);

alter table public.scans add column if not exists vision_output_id uuid;
alter table public.scans drop constraint if exists scans_vision_output_id_fkey;
alter table public.scans add constraint scans_vision_output_id_fkey
  foreign key (vision_output_id) references public.ai_outputs (id) on delete set null;

alter table public.guides add column if not exists guide_output_id uuid;
alter table public.guides add column if not exists image_output_id uuid;
alter table public.guides drop constraint if exists guides_guide_output_id_fkey;
alter table public.guides add constraint guides_guide_output_id_fkey
  foreign key (guide_output_id) references public.ai_outputs (id) on delete set null;
alter table public.guides drop constraint if exists guides_image_output_id_fkey;
alter table public.guides add constraint guides_image_output_id_fkey
  foreign key (image_output_id) references public.ai_outputs (id) on delete set null;
-- The guide text now lives in ai_outputs; new rows leave body empty.
alter table public.guides alter column body drop not null;

alter table public.ai_outputs enable row level security;
grant select on public.ai_outputs to authenticated;
grant all on public.ai_outputs to service_role;
drop policy if exists ai_outputs_select_own on public.ai_outputs;
create policy ai_outputs_select_own on public.ai_outputs
  for select to authenticated using (user_id = auth.uid() and public.is_account());

-- -------------------------------------------------------- ai-images bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-images', 'ai-images', false, 10485760, array['image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Read own folder only. No insert/update/delete policy: users cannot upload or alter AI images.
drop policy if exists ai_images_objects_select on storage.objects;
create policy ai_images_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'ai-images' and (storage.foldername(name))[1] = auth.uid()::text and public.is_account());

-- ------------------------------------------- writes (server only, atomic)
-- p_provider is whoever read the photo: AI_PROFILE=prod -> 'openai', dev -> 'gemini'.
create or replace function public.save_scan(
  p_user uuid, p_image_path text, p_cutout_path text, p_image_hash text, p_vision jsonb,
  p_provider text, p_model text, p_version text, p_fabric_final text, p_fabric_source text
) returns uuid
language plpgsql
set search_path = public
as $$
declare v_scan uuid; v_out uuid;
begin
  insert into scans (user_id, image_path, cutout_path, image_hash, fabric_final, fabric_source)
  values (p_user, p_image_path, p_cutout_path, p_image_hash, p_fabric_final, p_fabric_source)
  returning id into v_scan;
  insert into ai_outputs (user_id, scan_id, kind, provider, model, version, output)
  values (p_user, v_scan, 'vision', p_provider, p_model, p_version, p_vision)
  returning id into v_out;
  update scans set vision_output_id = v_out where id = v_scan;
  return v_scan;
end;
$$;

create or replace function public.save_guide_text(
  p_scan uuid, p_kb uuid, p_body jsonb, p_provider text, p_model text, p_version text
) returns void
language plpgsql
set search_path = public
as $$
declare v_out uuid; v_guide uuid;
begin
  insert into ai_outputs (user_id, scan_id, kb_entry_id, kind, provider, model, version, output)
  select s.user_id, s.id, p_kb, 'guide', p_provider, p_model, p_version, p_body from scans s where s.id = p_scan
  returning id into v_out;
  if v_out is null then raise exception 'scan % not found', p_scan; end if;
  select id into v_guide from guides where scan_id = p_scan and kb_entry_id = p_kb order by id limit 1;
  if v_guide is null then
    insert into guides (scan_id, kb_entry_id, guide_output_id, outdated) values (p_scan, p_kb, v_out, false);
  else
    update guides set guide_output_id = v_out, outdated = false where id = v_guide;
  end if;
end;
$$;

create or replace function public.save_concept_image(
  p_scan uuid, p_kb uuid, p_path text, p_provider text, p_model text, p_version text
) returns void
language plpgsql
set search_path = public
as $$
declare v_out uuid; v_guide uuid;
begin
  insert into ai_outputs (user_id, scan_id, kb_entry_id, kind, provider, model, version, image_path)
  select s.user_id, s.id, p_kb, 'concept_image', p_provider, p_model, p_version, p_path from scans s where s.id = p_scan
  returning id into v_out;
  if v_out is null then raise exception 'scan % not found', p_scan; end if;
  select id into v_guide from guides where scan_id = p_scan and kb_entry_id = p_kb order by id limit 1;
  if v_guide is null then
    -- No guide text yet: an outdated placeholder, so opening the guide writes it.
    insert into guides (scan_id, kb_entry_id, image_output_id, outdated) values (p_scan, p_kb, v_out, true);
  else
    update guides set image_output_id = v_out where id = v_guide;
  end if;
end;
$$;

revoke all on function public.save_scan(uuid, text, text, text, jsonb, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.save_guide_text(uuid, uuid, jsonb, text, text, text) from public, anon, authenticated;
revoke all on function public.save_concept_image(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_scan(uuid, text, text, text, jsonb, text, text, text, text, text) to service_role;
grant execute on function public.save_guide_text(uuid, uuid, jsonb, text, text, text) to service_role;
grant execute on function public.save_concept_image(uuid, uuid, text, text, text, text) to service_role;

-- ---------------------------------------------- backfill from old columns
-- Idempotent: only rows not yet linked. 0012 runs it again (for anything the old app version wrote
-- meanwhile) before dropping the old columns. Every scan and guide written before 0011 came from Gemini
-- (the app version without AI_PROFILE providers), so 'gemini' is recorded for them; Concepts keep the
-- provider stored in guides.image_provider. New rows record the real provider through save_scan,
-- save_guide_text and save_concept_image.
create or replace function public.backfill_ai_outputs() returns void
language plpgsql
set search_path = public
as $$
declare r record; v_out uuid;
begin
  for r in select id, user_id, vision_json, model_name, model_version, created_at from scans
           where vision_json is not null and vision_output_id is null loop
    insert into ai_outputs (user_id, scan_id, kind, provider, model, version, output, created_at)
    values (r.user_id, r.id, 'vision', 'gemini', r.model_name, r.model_version, r.vision_json, r.created_at)
    returning id into v_out;
    update scans set vision_output_id = v_out where id = r.id;
  end loop;

  -- Guide text: skip the empty placeholder a Concept-first row carries (not AI output).
  for r in select g.id, g.scan_id, g.kb_entry_id, g.body, s.user_id from guides g join scans s on s.id = g.scan_id
           where g.guide_output_id is null and g.body is not null
             and jsonb_array_length(coalesce(g.body -> 'steps', '[]'::jsonb)) > 0 loop
    insert into ai_outputs (user_id, scan_id, kb_entry_id, kind, provider, model, version, output)
    values (r.user_id, r.scan_id, r.kb_entry_id, 'guide', 'gemini', null, null, r.body)
    returning id into v_out;
    update guides set guide_output_id = v_out where id = r.id;
  end loop;

  -- image_provider was "openai:photo-v1" (provider:concept version) or a bare provider.
  for r in select g.id, g.scan_id, g.kb_entry_id, g.after_image_path, g.image_provider, s.user_id
           from guides g join scans s on s.id = g.scan_id
           where g.image_output_id is null and g.after_image_path is not null loop
    insert into ai_outputs (user_id, scan_id, kb_entry_id, kind, provider, model, version, image_path)
    values (r.user_id, r.scan_id, r.kb_entry_id, 'concept_image',
            case when split_part(coalesce(r.image_provider, 'openai'), ':', 1) = 'gemini' then 'gemini' else 'openai' end,
            null, nullif(split_part(coalesce(r.image_provider, ''), ':', 2), ''), r.after_image_path)
    returning id into v_out;
    update guides set image_output_id = v_out where id = r.id;
  end loop;
end;
$$;
revoke all on function public.backfill_ai_outputs() from public, anon, authenticated;

select public.backfill_ai_outputs();

notify pgrst, 'reload schema';
