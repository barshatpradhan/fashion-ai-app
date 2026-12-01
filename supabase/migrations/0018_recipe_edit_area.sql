-- Masked Concept editing (owner, 2026-12-01: "don't completely change the garments, do some little redesigns"). Each
-- recipe may name the part of the garment it changes; the Concept then redraws only that part and keeps the rest of
-- the garment's own photo. Values: lib/domain/vocabulary.ts EDIT_AREAS. Additive; the importer always sends the column
-- (null when blank), so an unchanged reviewed recipe stays "unchanged" and keeps its review.

alter table public.kb_recipes add column if not exists edit_area text;
alter table public.kb_recipes drop constraint if exists kb_recipes_edit_area_check;
alter table public.kb_recipes add constraint kb_recipes_edit_area_check check (edit_area is null or edit_area in (
  'whole', 'sleeves', 'cuffs', 'collar', 'neckline', 'hood', 'pockets', 'buttons', 'waistband', 'knees', 'elbows', 'hem',
  'lower', 'upper'
));

notify pgrst, 'reload schema';
