-- Proves 0013_kb_split.sql on a real database WITHOUT keeping it: everything runs in one transaction that is
-- rolled back at the end. Run from the repo root:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/0013_kb_split.check.sql
-- Any failed check raises an exception (and the transaction is rolled back anyway).
\set QUIET on
begin;

create temp table before_kb as select id, slug, kind, title, body, tags, difficulty, tools, steps, sources, status, reviewed_by, result from public.kb_entries;
create temp table before_links as
  select 'scan_matches' as t, count(*) as n from public.scan_matches
  union all select 'guides', count(*) from public.guides where kb_entry_id is not null
  union all select 'garments', count(*) from public.garments where recipe_id is not null
  union all select 'ai_outputs', count(*) from public.ai_outputs where kb_entry_id is not null;

\i supabase/migrations/0013_kb_split.sql
\set QUIET off

-- Row counts per kind, before and after.
select b.kind, b.n as before, coalesce(a.n, 0) as after
from (select kind, count(*) n from before_kb group by kind) b
left join (select kind, count(*) n from public.kb_items group by kind) a using (kind) order by 1;

do $$
begin
  -- 1. Every old row is in kb_items with the same id, slug, kind, title, tags, status and reviewer.
  if exists (select 1 from before_kb b left join public.kb_items i on i.id = b.id
             where i.id is null or i.slug <> b.slug or i.kind <> b.kind or i.title <> b.title or i.tags <> b.tags
                or i.status <> b.status or i.reviewed_by is distinct from b.reviewed_by) then
    raise exception 'CHECK FAILED: an old row lost its id or fields';
  end if;
  if (select count(*) from public.kb_items) <> (select count(*) from before_kb) then
    raise exception 'CHECK FAILED: row count changed';
  end if;
  -- 2. The compatibility view returns the same content as the old table.
  if exists (select 1 from before_kb b left join public.kb_entries v on v.id = b.id
             where v.id is null or v.body is distinct from b.body or v.difficulty is distinct from b.difficulty
                or v.steps is distinct from b.steps or v.sources is distinct from b.sources
                or v.result is distinct from b.result
                or replace(coalesce(v.tools, ''), ' ', '') <> replace(coalesce(b.tools, ''), ' ', '')) then
    raise exception 'CHECK FAILED: kb_entries view differs from the old table';
  end if;
  -- 3. Every existing link still resolves to a kb_items row, and no link was lost.
  if exists (select 1 from public.scan_matches m left join public.kb_items i on i.id = m.kb_entry_id where i.id is null)
     or exists (select 1 from public.guides g left join public.kb_items i on i.id = g.kb_entry_id where g.kb_entry_id is not null and i.id is null)
     or exists (select 1 from public.garments g left join public.kb_items i on i.id = g.recipe_id where g.recipe_id is not null and i.id is null)
     or exists (select 1 from public.ai_outputs a left join public.kb_items i on i.id = a.kb_entry_id where a.kb_entry_id is not null and i.id is null) then
    raise exception 'CHECK FAILED: a link no longer resolves';
  end if;
  if (select sum(n) from before_links) <> (
      (select count(*) from public.scan_matches) + (select count(*) from public.guides where kb_entry_id is not null)
    + (select count(*) from public.garments where recipe_id is not null) + (select count(*) from public.ai_outputs where kb_entry_id is not null)) then
    raise exception 'CHECK FAILED: links were lost';
  end if;
  -- 4. Foreign keys now point at kb_items.
  if exists (select 1 from pg_constraint where confrelid = 'public.kb_entries_legacy'::regclass) then
    raise exception 'CHECK FAILED: a foreign key still points at the old table';
  end if;
  -- 5. A detail row cannot belong to an item of another kind.
  begin
    insert into public.kb_history (item_id, named_style, sources)
    select id, 'x-test', '[{"citation":"c","url":"https://e.x","accessed":"d"}]' from public.kb_items where kind = 'redesign' limit 1;
    raise exception 'CHECK FAILED: a history row was attached to a recipe item';
  exception when foreign_key_violation then null;
  end;
  raise notice 'all kb split checks passed';
end $$;

select t as linked_table, n as links from before_links order by 1;

rollback;
