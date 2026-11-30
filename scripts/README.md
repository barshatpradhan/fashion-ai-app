# Demo scripts

- `npm run seed:demo [-- --photos <folder>]` creates the demo account and prints `DEMO_USER_ID`.
- `npm run prescan [-- --scan <id>]` warms the free guide and concept image for the demo account's existing scans.

Day before: sign in via `/demo?key=...`, upload each stage photo once in `/scan`, then run `npm run prescan`.
(The browser resizes uploads, so only photos uploaded through the real app warm the right image hash.)
- `npm run move:ai-images [-- --apply]` moves Concept images (AI-made) from the `garments` bucket to `ai-images`. Run once after `0011_ai_outputs.sql` **and** the deploy of the version that reads `ai-images` (the older version reads Concepts from `garments`). Without `--apply` it only lists them. Files already copied into `ai-images` are finished by removing the leftover original.

# AI scripts

Switch providers with one line in `.env`: `AI_PROFILE=prod` (OpenAI for every job) or `AI_PROFILE=dev` (Gemini). A shell variable wins over `.env`, e.g. `AI_PROFILE=dev npm run ai:smoke`. Models, costs and latencies: [docs/ai-models.md](../docs/ai-models.md).

Both scripts read photos from `tests/fixtures/ai/` (git-ignored, no photos of people): garment photos (`denim-jacket`, `white-tee`, `striped-tee`, `blue-dress`) and one `care-label` photo.

- `npm run ai:smoke` runs every AI job once for the current profile, through the functions the app calls. It prints the job, provider/model, latency and a pass/fail per check, and exits 1 on any failure. It costs about $0.10 on prod, almost all of it the two Concept images.
- `npm run ai:compare -- --jobs vision,label,guide,stylist,edit,text [--budget 2]` compares OpenAI candidates per job. Its cost comes from the reported token usage, and it stops at the budget. Readings, guides and images go to `.cache/ai-compare/` for review. The image jobs cost about $1.
