-- Run only after the app version that reads ai_outputs (0011) is deployed and checked, and after
-- `npm run move:ai-images -- --apply`. Copies anything the old version wrote meanwhile, then removes the
-- old AI columns so AI output is stored in ai_outputs only.
select public.backfill_ai_outputs();

alter table public.scans drop column if exists vision_json;
alter table public.scans drop column if exists model_name;
alter table public.scans drop column if exists model_version;
alter table public.guides drop column if exists body;
alter table public.guides drop column if exists after_image_path;
alter table public.guides drop column if exists image_provider;

drop function if exists public.backfill_ai_outputs();

notify pgrst, 'reload schema';
