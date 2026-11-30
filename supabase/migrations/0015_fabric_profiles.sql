-- Fabric recognition and fabric profiles (docs/superpowers/specs/2026-11-30-fabric-recognition-design.md §5.4a).
-- Additive only; nothing user-made is rewritten. Old scans keep working: the app maps an old "fabric" value that
-- is a fibre (cotton, wool, …) to the fibre at read time.
--
--   kb_fabrics   one profile per fabric OR fibre: material_kind, made, recognise, history, history_sources.
--                Existing rows get material_kind from their word, so an unchanged CSV row stays "unchanged" on
--                import (and a reviewed row stays reviewed).
--   scans        fibre_final, fibre_source, label_composition (the care label's composition and printed text).
--   corrections  field may be 'fibre'.
--   ai_outputs   kind may be 'care_label' (stored like every AI result; counted for the daily cap).
--   save_scan    takes p_fibre_final / p_fibre_source (default null, so the app version still running keeps working).

-- ------------------------------------------------------------- kb_fabrics
alter table public.kb_fabrics add column if not exists material_kind text not null default 'fabric';
alter table public.kb_fabrics drop constraint if exists kb_fabrics_material_kind_check;
alter table public.kb_fabrics add constraint kb_fabrics_material_kind_check check (material_kind in ('fabric', 'fibre'));
alter table public.kb_fabrics add column if not exists made text;
alter table public.kb_fabrics add column if not exists recognise text;
alter table public.kb_fabrics add column if not exists history text;
alter table public.kb_fabrics add column if not exists history_sources jsonb;
alter table public.kb_fabrics drop constraint if exists kb_fabrics_history_sources_check;
alter table public.kb_fabrics add constraint kb_fabrics_history_sources_check
  check (history_sources is null or jsonb_typeof(history_sources) = 'array');

-- The fibre words of lib/domain/vocabulary.ts FIBRES at the time of writing.
update public.kb_fabrics set material_kind = 'fibre'
where fabric in ('cotton', 'linen', 'silk', 'wool', 'cashmere', 'alpaca', 'mohair', 'hemp', 'polyester',
                 'polyester blend', 'nylon', 'acrylic', 'viscose', 'rayon', 'lyocell', 'modal', 'elastane', 'leather')
  and material_kind <> 'fibre';

-- ------------------------------------------------------------------ scans
alter table public.scans add column if not exists fibre_final text;
alter table public.scans add column if not exists fibre_source text;
alter table public.scans drop constraint if exists scans_fibre_source_check;
alter table public.scans add constraint scans_fibre_source_check
  check (fibre_source is null or fibre_source in ('vision', 'label', 'user'));
alter table public.scans add column if not exists label_composition jsonb;

-- ------------------------------------------------------------ corrections
alter table public.corrections drop constraint if exists corrections_field_check;
alter table public.corrections add constraint corrections_field_check
  check (field in ('fabric', 'fibre', 'garment_type', 'named_style'));

-- ------------------------------------------------------------- ai_outputs
-- care_label carries `output` and no image, which ai_outputs_shape already requires of every non-image kind.
alter table public.ai_outputs drop constraint if exists ai_outputs_kind_check;
alter table public.ai_outputs add constraint ai_outputs_kind_check
  check (kind in ('vision', 'guide', 'concept_image', 'care_label'));

-- --------------------------------------------------------------- save_scan
drop function if exists public.save_scan(uuid, text, text, text, jsonb, text, text, text, text, text);
create or replace function public.save_scan(
  p_user uuid, p_image_path text, p_cutout_path text, p_image_hash text, p_vision jsonb,
  p_provider text, p_model text, p_version text, p_fabric_final text, p_fabric_source text,
  p_fibre_final text default null, p_fibre_source text default null
) returns uuid
language plpgsql
set search_path = public
as $$
declare v_scan uuid; v_out uuid;
begin
  insert into scans (user_id, image_path, cutout_path, image_hash, fabric_final, fabric_source, fibre_final, fibre_source)
  values (p_user, p_image_path, p_cutout_path, p_image_hash, p_fabric_final, p_fabric_source, p_fibre_final, p_fibre_source)
  returning id into v_scan;
  insert into ai_outputs (user_id, scan_id, kind, provider, model, version, output)
  values (p_user, v_scan, 'vision', p_provider, p_model, p_version, p_vision)
  returning id into v_out;
  update scans set vision_output_id = v_out where id = v_scan;
  return v_scan;
end;
$$;
revoke all on function public.save_scan(uuid, text, text, text, jsonb, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_scan(uuid, text, text, text, jsonb, text, text, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
