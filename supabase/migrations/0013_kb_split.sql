-- Knowledge base split: one table per kind of content instead of one mixed kb_entries table.
--
--   kb_items     one row per entry, whatever its kind: id (unchanged from kb_entries), slug, kind, title, tags,
--                position, review status. The only KB table other tables point at.
--   kb_recipes   redesign recipes     (kind 'redesign')  1:1 with kb_items
--   kb_history   Named Style history  (kind 'history')   1:1, one row per Named Style
--   kb_fabrics   fabric notes         (kind 'fabric')    1:1, one row per fabric
--   kb_garments  garment knowledge    (kind 'garment')   1:1, one row per garment type (new)
--
-- A detail row can only belong to an item of its own kind: (item_id, kind) references kb_items (id, kind).
-- Existing rows are copied with their ids, so scan_matches, guides, garments.recipe_id and ai_outputs keep
-- resolving; their foreign keys are re-pointed at kb_items. The old table is kept as kb_entries_legacy and a
-- read-only view named kb_entries (same columns as before) serves code that has not moved yet. 0014 drops both.
-- `position` is the row's order in its CSV file: matching breaks ties by it (previously the table's
-- unspecified row order).

-- ------------------------------------------------------------------ tables
create table public.kb_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  kind text not null check (kind in ('redesign', 'history', 'fabric', 'garment')),
  title text not null check (btrim(title) <> ''),
  tags text[] not null default '{}',
  position integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'reviewed')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, kind)
);
create index kb_items_tags_idx on public.kb_items using gin (tags);
create index kb_items_kind_status_idx on public.kb_items (kind, status, position);

create table public.kb_recipes (
  item_id uuid primary key,
  kind text not null default 'redesign' check (kind = 'redesign'),
  body text,
  difficulty text not null check (difficulty in ('beginner', 'intermediate', 'advanced')),
  time_estimate text,
  tools text[] not null default '{}',
  steps text[] not null check (cardinality(steps) > 0),
  result text check (result is null or char_length(result) <= 400),
  garment_types text[] not null default '{}',
  skills text[] not null default '{}',
  foreign key (item_id, kind) references public.kb_items (id, kind) on delete cascade
);

create table public.kb_history (
  item_id uuid primary key,
  kind text not null default 'history' check (kind = 'history'),
  named_style text not null unique,
  body text,
  era text,
  sources jsonb not null check (jsonb_typeof(sources) = 'array' and jsonb_array_length(sources) > 0),
  foreign key (item_id, kind) references public.kb_items (id, kind) on delete cascade
);

create table public.kb_fabrics (
  item_id uuid primary key,
  kind text not null default 'fabric' check (kind = 'fabric'),
  fabric text not null unique,
  body text,
  care text,
  sewing_tips text,
  cutting_tips text,
  foreign key (item_id, kind) references public.kb_items (id, kind) on delete cascade
);

create table public.kb_garments (
  item_id uuid primary key,
  kind text not null default 'garment' check (kind = 'garment'),
  garment_type text not null unique,
  body text,
  parts text[] not null default '{}',
  construction text,
  recognise text,
  remakes_well text,
  common_fabrics text[] not null default '{}',
  foreign key (item_id, kind) references public.kb_items (id, kind) on delete cascade
);

create or replace function public.kb_touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger kb_items_touch before update on public.kb_items
  for each row execute function public.kb_touch_updated_at();

-- ------------------------------------------------------------------ copy (ids unchanged)
-- position: the old table's physical row order (the order rows were imported in), per kind.
insert into public.kb_items (id, slug, kind, title, tags, position, status, reviewed_by)
select id, slug, kind, title, tags,
       (row_number() over (partition by kind order by ctid))::int - 1,
       status, reviewed_by
from public.kb_entries;

insert into public.kb_recipes (item_id, body, difficulty, tools, steps, result)
select e.id, e.body, e.difficulty,
       coalesce(array(select btrim(t) from unnest(string_to_array(e.tools, ',')) t where btrim(t) <> ''), '{}'),
       array(select jsonb_array_elements_text(e.steps)),
       e.result
from public.kb_entries e where e.kind = 'redesign';

insert into public.kb_history (item_id, named_style, body, sources)
select e.id, e.tags[1], e.body, e.sources from public.kb_entries e where e.kind = 'history';

-- The fabric is the row's first tag (every existing fabric row is tagged with its fabric first).
insert into public.kb_fabrics (item_id, fabric, body)
select e.id, e.tags[1], e.body from public.kb_entries e where e.kind = 'fabric';

do $$
declare n_old int; n_new int;
begin
  select count(*) into n_old from public.kb_entries;
  select (select count(*) from public.kb_recipes) + (select count(*) from public.kb_history)
       + (select count(*) from public.kb_fabrics) + (select count(*) from public.kb_garments) into n_new;
  if n_old <> n_new or n_old <> (select count(*) from public.kb_items) then
    raise exception 'kb split: % old rows, % detail rows, % items', n_old, n_new, (select count(*) from public.kb_items);
  end if;
end $$;

-- ------------------------------------------------------------------ re-point foreign keys
alter table public.scan_matches drop constraint scan_matches_kb_entry_id_fkey,
  add constraint scan_matches_kb_entry_id_fkey foreign key (kb_entry_id) references public.kb_items (id) on delete cascade;
alter table public.guides drop constraint guides_kb_entry_id_fkey,
  add constraint guides_kb_entry_id_fkey foreign key (kb_entry_id) references public.kb_items (id) on delete set null;
alter table public.garments drop constraint garments_recipe_id_fkey,
  add constraint garments_recipe_id_fkey foreign key (recipe_id) references public.kb_items (id) on delete set null;
alter table public.ai_outputs drop constraint ai_outputs_kb_entry_id_fkey,
  add constraint ai_outputs_kb_entry_id_fkey foreign key (kb_entry_id) references public.kb_items (id) on delete set null;

-- ------------------------------------------------------------------ old table -> read-only view
alter table public.kb_entries rename to kb_entries_legacy;
revoke all on public.kb_entries_legacy from anon, authenticated;

-- Same columns, in the same order, as the old table. security_invoker: the base tables' RLS applies, so
-- anon and signed-in users still see reviewed rows only.
create view public.kb_entries with (security_invoker = true) as
select i.id, i.kind, i.title,
       coalesce(r.body, h.body, f.body, g.body) as body,
       i.tags,
       r.difficulty,
       nullif(array_to_string(r.tools, ', '), '') as tools,
       case when r.item_id is null then null else to_jsonb(r.steps) end as steps,
       h.sources,
       i.status, i.reviewed_by,
       null::vector(768) as embedding,
       i.slug,
       r.result
from public.kb_items i
left join public.kb_recipes r on r.item_id = i.id
left join public.kb_history h on h.item_id = i.id
left join public.kb_fabrics f on f.item_id = i.id
left join public.kb_garments g on g.item_id = i.id;

-- ------------------------------------------------------------------ RLS and grants (as 0001 / 0005)
alter table public.kb_items enable row level security;
alter table public.kb_recipes enable row level security;
alter table public.kb_history enable row level security;
alter table public.kb_fabrics enable row level security;
alter table public.kb_garments enable row level security;

-- Reviewed rows readable by everyone, as before; no write policies (writes go through the service role).
create policy kb_items_read_reviewed on public.kb_items
  for select to anon, authenticated using (status = 'reviewed');
create policy kb_recipes_read_reviewed on public.kb_recipes
  for select to anon, authenticated using (exists (select 1 from public.kb_items i where i.id = item_id and i.status = 'reviewed'));
create policy kb_history_read_reviewed on public.kb_history
  for select to anon, authenticated using (exists (select 1 from public.kb_items i where i.id = item_id and i.status = 'reviewed'));
create policy kb_fabrics_read_reviewed on public.kb_fabrics
  for select to anon, authenticated using (exists (select 1 from public.kb_items i where i.id = item_id and i.status = 'reviewed'));
create policy kb_garments_read_reviewed on public.kb_garments
  for select to anon, authenticated using (exists (select 1 from public.kb_items i where i.id = item_id and i.status = 'reviewed'));

grant select, insert, update, delete on public.kb_items, public.kb_recipes, public.kb_history, public.kb_fabrics, public.kb_garments
  to anon, authenticated, service_role;
grant select on public.kb_entries to anon, authenticated, service_role;
revoke insert, update, delete on public.kb_entries from anon, authenticated, service_role;

-- ------------------------------------------------------------------ import (server only, all or nothing)
-- p_rows: [{slug, kind, title, tags, position, detail: {<every detail column except item_id and kind>}}].
-- Validation happens before this is called (npm run kb:import); this only writes, in one transaction:
--   new slug            -> inserted as draft
--   content changed     -> updated and reset to draft (reviewed_by / reviewed_at cleared)
--   only `result` changed (recipes) -> result updated, review kept (it only briefs the Concept image)
--   unchanged           -> left as it is (reviewed rows stay reviewed)
-- position is always refreshed (row order, not content). Returns counts per kind.
create or replace function public.kb_import(p_rows jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  r jsonb;
  v_kind text;
  v_table text;
  v_id uuid;
  v_old_kind text;
  v_old jsonb;
  v_new jsonb;
  v_detail jsonb;
  v_key text;
  counts jsonb := '{"redesign":{"inserted":0,"updated":0,"unchanged":0,"resultOnly":0},
                    "history":{"inserted":0,"updated":0,"unchanged":0,"resultOnly":0},
                    "fabric":{"inserted":0,"updated":0,"unchanged":0,"resultOnly":0},
                    "garment":{"inserted":0,"updated":0,"unchanged":0,"resultOnly":0}}';
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    v_kind := r->>'kind';
    v_table := case v_kind when 'redesign' then 'kb_recipes' when 'history' then 'kb_history'
                           when 'fabric' then 'kb_fabrics' when 'garment' then 'kb_garments' end;
    if v_table is null then raise exception 'kb_import: % has unknown kind %', r->>'slug', v_kind; end if;
    v_detail := (r->'detail') - 'item_id' - 'kind';

    select id, kind into v_id, v_old_kind from kb_items where slug = r->>'slug';
    if v_id is null then
      insert into kb_items (slug, kind, title, tags, position, status)
      values (r->>'slug', v_kind, r->>'title', array(select jsonb_array_elements_text(r->'tags')), (r->>'position')::int, 'draft')
      returning id into v_id;
      execute format('insert into %I select * from jsonb_populate_record(null::%I, $1)', v_table, v_table)
        using v_detail || jsonb_build_object('item_id', v_id, 'kind', v_kind);
      v_key := 'inserted';
    else
      if v_old_kind <> v_kind then
        raise exception 'kb_import: % is a % entry; it cannot become %', r->>'slug', v_old_kind, v_kind;
      end if;
      execute format('select to_jsonb(d) - ''item_id'' - ''kind'' from %I d where item_id = $1', v_table) into v_old using v_id;
      select jsonb_build_object('title', title, 'tags', to_jsonb(tags)) || coalesce(v_old, '{}'::jsonb) into v_old
        from kb_items where id = v_id;
      v_new := jsonb_build_object('title', r->>'title', 'tags', r->'tags') || v_detail;
      if (v_old - 'result') = (v_new - 'result') then
        if v_kind = 'redesign' and (v_old->'result') is distinct from (v_new->'result') then
          update kb_recipes set result = v_detail->>'result' where item_id = v_id;
          v_key := 'resultOnly';
        else
          v_key := 'unchanged';
        end if;
        update kb_items set position = (r->>'position')::int where id = v_id and position <> (r->>'position')::int;
      else
        update kb_items set title = r->>'title', tags = array(select jsonb_array_elements_text(r->'tags')),
          position = (r->>'position')::int, status = 'draft', reviewed_by = null, reviewed_at = null
          where id = v_id;
        execute format('delete from %I where item_id = $1', v_table) using v_id;
        execute format('insert into %I select * from jsonb_populate_record(null::%I, $1)', v_table, v_table)
          using v_detail || jsonb_build_object('item_id', v_id, 'kind', v_kind);
        v_key := 'updated';
      end if;
    end if;
    counts := jsonb_set(counts, array[v_kind, v_key], to_jsonb((counts #>> array[v_kind, v_key])::int + 1));
  end loop;
  return counts;
end;
$$;
revoke all on function public.kb_import(jsonb) from public, anon, authenticated;
grant execute on function public.kb_import(jsonb) to service_role;

notify pgrst, 'reload schema';
