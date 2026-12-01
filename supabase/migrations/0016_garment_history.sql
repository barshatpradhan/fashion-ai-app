-- Garment history (owner's guide, 2026-12-01: a plain jersey jumpsuit showed "No verified history for this piece").
-- Each garment-type profile in kb_garments may now carry a short history with its sources, held to the same rule as
-- a fabric profile's (0015): shown only once reviewed, and reviewing needs two independent sources (lib/kb/review.ts).
-- Additive only. kb_import (0013) copies detail columns by name, so it needs no change; the importer always sends
-- both columns (null when blank), so an unchanged reviewed row stays "unchanged" and keeps its review.

alter table public.kb_garments add column if not exists history text;
alter table public.kb_garments add column if not exists history_sources jsonb;
alter table public.kb_garments drop constraint if exists kb_garments_history_sources_check;
alter table public.kb_garments add constraint kb_garments_history_sources_check
  check (history_sources is null or jsonb_typeof(history_sources) = 'array');

notify pgrst, 'reload schema';
