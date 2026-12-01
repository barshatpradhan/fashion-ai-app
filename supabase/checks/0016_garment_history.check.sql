-- Proves 0016_garment_history.sql on a real database WITHOUT keeping it: everything runs in one transaction that
-- is rolled back at the end. Run from the repo root:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/0016_garment_history.check.sql
\set QUIET on
begin;

create temp table before_garments as select item_id from public.kb_garments;

\i supabase/migrations/0016_garment_history.sql

do $$
begin
  perform history, history_sources from public.kb_garments limit 1;
  if (select count(*) from public.kb_garments) <> (select count(*) from before_garments) then
    raise exception 'kb_garments row count changed';
  end if;
  if exists (select 1 from public.kb_garments where history is not null or history_sources is not null) then
    raise exception 'existing rows gained a history';
  end if;
  begin
    update public.kb_garments set history_sources = '{"not":"an array"}'::jsonb
      where item_id = (select item_id from public.kb_garments limit 1);
    raise exception 'history_sources accepted an object';
  exception when check_violation then null;
  end;
  raise notice '0016 checks passed';
end $$;

rollback;
