-- Completed pieces (owner, 2026-12-03): a cut-out that lost part of the garment (cut off by the photo's edge, or hidden
-- by arms, hands or a top) looks broken in the closet and on the WOS figure. The AI redraws the same garment whole,
-- once, when the scan says part is missing or when the owner asks; the closet and the figure show that drawing and the
-- real photo stays. Additive.

alter table public.garments add column if not exists complete_path text;

notify pgrst, 'reload schema';
