-- Proves 0015_fabric_profiles.sql on a real database WITHOUT keeping it: everything runs in one transaction that
-- is rolled back at the end. Run from the repo root:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/0015_fabric_profiles.check.sql
-- Any failed check raises an exception (and the transaction is rolled back anyway).
\set QUIET on
begin;

create temp table before_fabrics as select item_id, fabric from public.kb_fabrics;

\i supabase/migrations/0015_fabric_profiles.sql

do $$
declare v_user uuid; v_scan uuid; n int;
begin
  -- kb_fabrics: new columns, every row kept, fibre words marked as fibres
  perform material_kind, made, recognise, history, history_sources from public.kb_fabrics limit 1;
  if (select count(*) from public.kb_fabrics) <> (select count(*) from before_fabrics) then
    raise exception 'kb_fabrics row count changed';
  end if;
  if exists (select 1 from public.kb_fabrics where fabric = 'cotton' and material_kind <> 'fibre') then
    raise exception 'cotton is not marked as a fibre';
  end if;
  if exists (select 1 from public.kb_fabrics where fabric = 'denim' and material_kind <> 'fabric') then
    raise exception 'denim is not marked as a fabric';
  end if;
  begin
    update public.kb_fabrics set material_kind = 'yarn' where fabric = 'denim';
    raise exception 'material_kind accepted yarn';
  exception when check_violation then null;
  end;

  -- save_scan: old 10-argument call still works (defaults), new call stores the fibre
  select id into v_user from auth.users limit 1;
  if v_user is null then raise notice 'no users: scan checks skipped'; return; end if;
  v_scan := public.save_scan(v_user, 'check/x.jpg', 'check/x.png', 'check-0015-a', '{"is_garment":true}'::jsonb,
                             'openai', 'm', 'v', 'denim', 'vision');
  v_scan := public.save_scan(v_user, 'check/y.jpg', 'check/y.png', 'check-0015-b', '{"is_garment":true}'::jsonb,
                             'openai', 'm', 'v', 'denim', 'vision', 'cotton', 'vision');
  if (select fibre_final from public.scans where id = v_scan) is distinct from 'cotton' then
    raise exception 'save_scan did not store the fibre';
  end if;
  update public.scans set fibre_source = 'label', label_composition = '{"composition":[],"text":""}' where id = v_scan;
  begin
    update public.scans set fibre_source = 'guess' where id = v_scan;
    raise exception 'fibre_source accepted guess';
  exception when check_violation then null;
  end;

  -- corrections: fibre allowed; ai_outputs: care_label allowed with output, refused with an image
  insert into public.corrections (scan_id, field, ai_value, user_value) values (v_scan, 'fibre', 'cotton', 'linen');
  insert into public.ai_outputs (user_id, scan_id, kind, provider, model, output)
  values (v_user, v_scan, 'care_label', 'openai', 'm', '{"composition":[]}');
  begin
    insert into public.ai_outputs (user_id, scan_id, kind, provider, model, image_path)
    values (v_user, v_scan, 'care_label', 'openai', 'm', 'x.png');
    raise exception 'care_label accepted an image';
  exception when check_violation then null;
  end;
  select count(*) into n from public.ai_outputs where scan_id = v_scan and kind = 'care_label';
  if n <> 1 then raise exception 'care_label rows: %', n; end if;
end $$;

\set QUIET off
\echo '0015 checks passed (rolling back)'
rollback;
