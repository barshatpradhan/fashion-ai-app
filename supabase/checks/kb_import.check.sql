-- Proves `npm run kb:import` against a real database WITHOUT keeping anything: applies 0013, imports the
-- payload twice, checks the counts, and rolls everything back. Run from the repo root:
--   npm run kb:import -- --out .cache/kb/payload.json
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/kb_import.check.sql
\set QUIET on
begin;
create temp table before_status as select slug, status from public.kb_entries;
\i supabase/migrations/0013_kb_split.sql
create temp table payload (j text);
-- Read the file as one value: control characters that never appear in JSON as quote and delimiter.
\copy payload (j) from '.cache/kb/payload.json' with (format csv, quote e'\x01', delimiter e'\x02')
\set QUIET off

\echo '--- first import'
select key as kind, value as counts from jsonb_each(public.kb_import((select j::jsonb from payload))) order by key;

\echo '--- rows per table after the import'
select 'kb_recipes' as tbl, count(*) from public.kb_recipes union all select 'kb_history', count(*) from public.kb_history
union all select 'kb_fabrics', count(*) from public.kb_fabrics union all select 'kb_garments', count(*) from public.kb_garments
union all select 'kb_items', count(*) from public.kb_items order by 1;

\echo '--- status per kind (new rows must be drafts; reviewed rows must stay reviewed)'
select kind, status, count(*) from public.kb_items group by 1, 2 order by 1, 2;

do $$
begin
  if exists (select 1 from before_status b join public.kb_items i using (slug) where i.status <> b.status) then
    raise exception 'CHECK FAILED: an existing row changed review status';
  end if;
  if exists (select 1 from public.kb_items i where i.slug not in (select slug from before_status) and i.status <> 'draft') then
    raise exception 'CHECK FAILED: a new row is not a draft';
  end if;
end $$;

\echo '--- second import of the same files (must be all unchanged)'
select key as kind, value as counts from jsonb_each(public.kb_import((select j::jsonb from payload))) order by key;

\echo '--- the app read: reviewed kb_items with their detail rows'
select i.kind, count(*) as reviewed_rows, count(coalesce(r.item_id, h.item_id, f.item_id, g.item_id)) as with_detail
from public.kb_items i
left join public.kb_recipes r on r.item_id = i.id left join public.kb_history h on h.item_id = i.id
left join public.kb_fabrics f on f.item_id = i.id left join public.kb_garments g on g.item_id = i.id
where i.status = 'reviewed' group by 1 order by 1;

rollback;
