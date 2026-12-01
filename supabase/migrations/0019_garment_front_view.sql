-- Shoes facing the front on the WOS figure (owner, 2026-12-01: "the shoe should face front all together"). A shoe photo
-- is usually a side view, which no flip can turn to the front, so when a shoe is added the AI draws the pair facing the
-- front once from that photo; the figure shows that drawing and the closet keeps the real photo. Additive.

alter table public.garments add column if not exists front_path text;

notify pgrst, 'reload schema';
