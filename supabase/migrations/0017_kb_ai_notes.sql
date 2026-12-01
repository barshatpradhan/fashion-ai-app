-- AI fallback knowledge (owner, 2026-12-01): when the knowledge base has no reviewed entry for a garment type, fabric
-- or fibre, an AI with web search writes a short profile and history (lib/ai/knowledge.ts). One row per word, written
-- once and reused, shown in the app as "AI-written, not yet verified". It is also the queue a person reviews into
-- content/kb. Server only: RLS on with no policies, so only the service role reads or writes it.

create table if not exists public.kb_ai_notes (
  id uuid primary key default gen_random_uuid(),
  subject_kind text not null check (subject_kind in ('garment', 'fabric', 'fibre')),
  subject text not null,
  note jsonb not null check (jsonb_typeof(note) = 'object'),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  model text not null,
  created_at timestamptz not null default now(),
  unique (subject_kind, subject)
);

alter table public.kb_ai_notes enable row level security;
revoke all on table public.kb_ai_notes from anon, authenticated;

notify pgrst, 'reload schema';
