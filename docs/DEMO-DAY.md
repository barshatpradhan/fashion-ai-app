# REVIVO demo-day checklist

Plain-language guide for the presenter. Work top to bottom. Commands are run in a terminal inside the project folder. The `npm run` scripts read `.env` themselves.

## 1. One-time setup

1. **Create a Supabase project** at supabase.com (free tier is fine). Note the project URL, the `anon` key and the `service_role` key (Project Settings > API). Keep the service_role key secret.
2. **Apply the database migrations in order**, each file once:
   1. `supabase/migrations/0001_init.sql`
   2. `supabase/migrations/0002_demo_cache.sql`
   3. `supabase/migrations/0003_kb_slug.sql`
   4. `supabase/migrations/0004_closet.sql`
   5. `supabase/migrations/0005_grants.sql` (gives the API roles table access; without it every request fails with "permission denied", code 42501. RLS still decides which rows each user sees.)
   6. `supabase/migrations/0006_garments_bucket_limits.sql` (caps photo uploads at 5 MB, JPEG/PNG only)
   7. `supabase/migrations/0007_profile_fields.sql` (account display name; written only through `/api/profile`)
   8. `supabase/migrations/0008_kb_result.sql` (what a recipe's finished piece looks like)
   9. `supabase/migrations/0009_profile_email_account_type.sql` (profile `email` copied from the login, and `account_type`: `real`, `guest` or `demo`)
   10. `supabase/migrations/0010_scan_output_accounts_only.sql` (guests can upload, but only accounts can read scan results, matches, corrections and guides)
   11. `supabase/migrations/0011_ai_outputs.sql` (all AI output in its own `ai_outputs` table and `ai-images` bucket), then deploy the version that reads it, then `npm run move:ai-images -- --apply` to move existing Concept images into that bucket (not before the deploy: the older version reads them from `garments`)
   12. `supabase/migrations/0012_drop_old_ai_columns.sql`: **only after** the app version that reads `ai_outputs` is deployed and checked (it removes the old AI columns)
   13. `supabase/migrations/0013_kb_split.sql` (knowledge base split into `kb_items` + `kb_recipes`, `kb_history`, `kb_fabrics`, `kb_garments`; existing rows copied with their ids; the old table stays as `kb_entries_legacy` behind a read-only `kb_entries` view). Then `npm run kb:import` (new rows go in as drafts) and deploy the version that reads `kb_items`. To prove it first without keeping anything: `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/0013_kb_split.check.sql`, and for the import `npm run kb:import -- --out .cache/kb/payload.json` then `supabase/checks/kb_import.check.sql` (both roll back).
   14. `supabase/migrations/0014_kb_drop_legacy.sql`: **only after** the version that reads `kb_items` is deployed and checked (it drops the `kb_entries` view and the old table)
   15. `supabase/migrations/0015_fabric_profiles.sql` (fabric recognition: `kb_fabrics` profile columns, `scans.fibre_final` / `fibre_source` / `label_composition`, corrections may be `fibre`, `ai_outputs` kind `care_label`, `save_scan` takes the fibre). **Apply it before deploying** the version with fabric and fibre: that version passes the fibre to `save_scan` and every scan fails without it. Prove it first with `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/0015_fabric_profiles.check.sql` (rolls back). Then `npm run kb:import`: the 45 new fabric and fibre profiles go in as drafts; the 20 existing ones stay unchanged (and keep their review).

   Either paste each file into the SQL editor and run it, or set `SUPABASE_DB_URL` in `.env` (Connect > Session pooler URI, with the database password) and run, for each file:
   `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/<file>`
3. **Turn on Anonymous sign-ins**: Supabase dashboard > Authentication > Sign In / Providers > enable "Allow anonymous sign-ins". Without this, visitors cannot use the app.
4. **Storage bucket**: nothing to click. `0001_init.sql` creates the private `garments` bucket and its access rules. Just check it exists under Storage after migrating.
5. **Get the API keys.** For the demo (`AI_PROFILE=prod`), get an **OpenAI API key**: every AI job then runs on OpenAI. For building (`AI_PROFILE=dev`), get a **Gemini API key** (Google AI Studio) **and turn on billing for its project**. The free tier allows only 20 requests per day per model, and **0 image generations**, so dev Concept images answer "busy" until billing is on.
6. **Fill `.env`**: copy `.env.example` to `.env` and fill in:
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (same values as the URL and anon key above)
   - `OPENAI_API_KEY` (required when `AI_PROFILE=prod`) and/or `GEMINI_API_KEY` (required when `AI_PROFILE=dev`). The app names the missing key at startup. `IMAGE_PROVIDER` is retired; delete it from `.env`.
   - `DEMO_KEY`: a long random secret (30+ random characters). Anyone with it can sign in as the demo user, so do not share it.
   - `CRON_SECRET` (optional): a long random string. If set, the keep-alive job requires it (Vercel sends it automatically); if left unset, the job needs no auth.
   - `AI_PROFILE=prod` for the demo: OpenAI for every job. Use `AI_PROFILE=dev` while building: Gemini for every job (gemini-3.5-flash-lite, low-quality Concept images). Any single model can be overridden on its own line. Which model does what, and why, is in [ai-models.md](ai-models.md).
     | Job (prod) | Model | Median | Cost |
     |---|---|---|---|
     | Scan (garment reading) | gpt-6-luna | 2.6 s | ~$0.0003 |
     | Care label | gpt-6-luna | 1.3–1.8 s | ~$0.0002 |
     | Guide | gpt-5.4-mini | 2.4 s | ~$0.003 |
     | Style me | gpt-6-luna | 1.7 s | ~$0.0001 |
     | Concept (from photo / from text) | gpt-image-2.6-flare | 6.5 s / 5.8 s | ~$0.05 / ~$0.044 |
   - Check the AI end to end with `npm run ai:smoke` (one run of every job for the current profile; needs photos in `tests/fixtures/ai/`).
   - `AI_TIMEOUT_MS=30000` and `RENDER_TIMEOUT_MS=50000` (leave as is; single AI calls were measured spiking near 20 s, and image generation needs the longer timeout)
   - `DEMO_USER_ID`: filled in the next step.
7. **Create the demo account**: run `npm run seed:demo` (it only needs the Supabase variables; `DEMO_USER_ID` may still be blank). It prints a `DEMO_USER_ID`; copy it into `.env` (and later into Vercel). The demo user is created with the email `demo@revivo.local`, which `/demo` needs to sign you in. Optional: `npm run seed:demo -- --photos <folder>`.
8. **Check the security rules once**: run `npm run test:smoke`. It reads `.env` and should pass. It **fails** (never skips) if the Supabase variables are missing; if it fails, stop and fix before going on.
9. **Deploy to Vercel (the owner does this)**: import the repo, set the same env vars from `.env`, with `AI_PROFILE=prod`. `vercel.json` already schedules the daily keep-alive job (`/api/cron/keepalive`, 06:00 UTC).

## 2. Knowledge base

All history claims come from `content/kb/history.csv` and only show once a team member marks them reviewed. Recipes, fabric notes and garment knowledge live in `recipes.csv`, `fabrics.csv` and `garments.csv`. See `content/kb/README.md`.

1. `npm run kb:import` loads all four CSVs as drafts (all validated first; nothing is written if any row is invalid). Re-importing leaves unchanged reviewed rows alone; changed rows go back to draft.
2. For each entry, the reviewer opens every source link and checks the claim against it. Only then run:
   `npm run kb:review -- <slug> "<your name>"`
3. **Never review rows titled `[DEV] ...`.** They are placeholders, not real content.
4. A history entry whose source cannot be verified is **dropped** (delete the row, re-import). Do not soften the wording.

## 3. The day before

1. In Vercel, set `AI_PROFILE=prod` (make sure `OPENAI_API_KEY` is set) and **redeploy**. Use the same value in `.env` so `prescan` warms the same provider: demo-cache entries are per provider, so answers cached under `dev` are not used under `prod`.
2. On the **laptop** and the **phone**, open `https://<your-site>/demo?key=<DEMO_KEY>`. It signs you in as the demo user and goes to the home page.
3. Upload **each stage photo once** in `/scan`, through the real app, **on the exact device and browser you will present from** (the browser resizes and re-encodes uploads, so a different phone or browser can produce different image bytes and miss the cache). If you might present from both the laptop and the phone, upload each photo on both. Background removal runs on the GPU in a background worker (the page stays responsive) and its ~111 MB model starts downloading as soon as `/scan` opens, so **open `/scan` a minute before you upload**. It gives up after 12 s and uses the original photo, so a slow network cannot hang an upload.
4. Run `npm run prescan`. It pre-generates the free guide and concept image for the demo account's scans (`-- --scan <id>` for just one). Check its last line: **"images warmed" must equal the number of scans**. If it is lower, run it again (guides and images already stored are reused, not regenerated).
5. Check Supabase is awake: free projects pause after inactivity. The daily keep-alive cron prevents this; confirm the project is Active in the dashboard and the site loads data.
6. **Rehearse the whole demo once** (see section 4) on the real phone and network. Rehearse **"Style me" with the final closet** and the occasion you will use on stage, then **do not add or remove closet pieces afterwards**: the demo fallback for Looks is keyed by the closet's pieces plus the occasion, so any change means no cached Looks if the AI is slow.

## 4. On stage

Order, with what to say or point at:

1. **Upload** - "I photograph a garment I no longer wear." Use a prescanned stage photo in `/scan`.
2. **Result** - Point at the detected garment, fabric and named style.
3. **Free Recipe Guide** - Open the free recipe: step-by-step redesign with tools and difficulty, plus the sourced history.
4. **Story Card** - Show the shareable card for the piece.
5. **Free/Premium switch** (hidden, on the Profile page) - Before the demo, open **Profile** in the nav (`/profile`) and tap **Free** (under "Flip this account between Free and Premium to show both experiences"). Back on the result screen, point at the locked Recipe cards (marked "Premium", no link). The Upload and Look allowance counters are on **Closet** (`/closet`), **WOS** (`/wos`) and **Profile** (`/profile`), not on the result screen; on Free they show the real free counts (the demo account is still never blocked). Then tap **Upgrade to Premium** in the Subscription section on `/profile` (or **Premium** in the same switch) to unlock everything. If you open a locked guide instead, its page says "This guide is part of Premium" with an **Upgrade · $7.99/month** button.
6. **Closet** - Show the saved pieces.
7. **Style me** - Generate outfits from the closet.

## 5. If something goes wrong

- **Slow network**: the demo cache answers within `AI_TIMEOUT_MS` (30 s). Wait it out; do not refresh repeatedly.
- **"Our stylist is busy right now. Please try again in a moment."**: wait a few seconds and retry once.
- **Do not** scan new, un-prescanned photos on stage. Stick to the photos you uploaded and prescanned.
- If sign-in fails, reopen `/demo?key=...`. If it still fails, check `DEMO_USER_ID` and that the Supabase project is awake.

## 6. Known limits and owner decisions

- The background-removal library (`@imgly/background-removal`) is **AGPL-3.0** and downloads its model files from **IMG.LY** at runtime. Decide on licensing and hosting before any public launch.
- **Knowledge base review is still open.** The 8 history entries are drafts, so results show "No verified history" until a team member reviews them (`kb:review`). The 20 recipes and 5 fabric notes were marked reviewed as `claude-dev` so the flow could be tested: re-review them under your own names.
- The anonymous Free allowance (10 uploads, 10 looks) is per browser session; the demo account is never blocked.

- **Worn photos (tap the garment).** The first time a phone uses it, the garment picker downloads its model: about
  190 MB on phones with WebGPU (about 106 MB otherwise), then it stays on the phone. Opening the scan page on Wi-Fi
  starts the download and warm-up in the background; do this on the demo phone the day before. Reading a photo then
  takes about 11-30 s on a laptop graphics chip (up to 45 s is allowed; the screen says it can take up to a minute on a
  phone). One tap may keep all the clothing: press "Smaller" for just the piece. No migration is needed.

## 7. Verified against the real project (2026-11-23/24)

Checked by hand in the browser (desktop Chrome) against the live Supabase project, Gemini `gemini-3.5-flash` and OpenAI `gpt-image-2`:

- **Database**: all 10 tables answer through the API; anonymous sign-in works; `npm run test:smoke` passes 5/5 (RLS isolation, no client writes to scans or credits, reviewed vs draft KB rows, bucket refuses files over 5 MB and non-images).
- **Scan**: denim jacket photo -> features (type, collar, pockets, pattern, sleeves, front, colours), fabric note, 1 free + 3 Premium recipes. Breton shirt -> `breton-stripe` 0.95 and the sourced Marinière history (checked with that row reviewed, then returned to draft). Blurry photo -> "too blurry or dark"; coffee cup -> "couldn't find a garment".
- **Premium gate**: as a Free user, the 3 locked recipes return `402 premium_required` with no steps; recipes not matched to the scan return `404`.
- **Correction**: changing the type to "shirt" re-ran the lookup (new free recipe, `scan_matches` replaced) and the guide was rewritten for a shirt.
- **Guide**: steps, Concept image with the CONCEPT badge (render ~30 s), Before/Concept toggle, "I made this" -> remake on the rail as a concept piece, original marked transformed, Garment Story card with the badge.
- **Closet**: list, Quick add (cut-out, allowance 9 -> 8), delete (row and Storage files removed, in-page confirm).
- **Looks**: "Style me" built a Look from two real closet pieces on the drawn model; saving it wrote an `outfits` row.
- **Demo tooling**: `seed:demo` created the Premium demo account; `/demo?key=` signs in (307) and a wrong key is 404; the keep-alive cron answers 200 with `CRON_SECRET` and 401 without.
- **Layout**: at 390 px every page has no horizontal scroll and every control is >= 44 px (inline text links excepted); 1440 px checked for overflow.
- **Not verified**: the Download button on the Story card, and a real phone. (`prescan` was verified later, after the Gemini key was replaced: 1 guide and 1 image warmed.)

## 8. Accounts (sign up, log in, profile)

Guests are still signed in anonymously, so there is no sign-up wall. **Sign up** turns that same guest into an account: same user id, so the closet, scans and looks stay. **Log in** to another account leaves the guest's pieces behind, with a warning first. Premium needs an account: a guest who taps Upgrade is sent to sign up. The subscription section is a placeholder ("Demo: no payment is taken."); a real payment provider plugs in at `lib/billing/paymentProvider.ts`.

Supabase dashboard settings:

1. **Authentication > Sign In / Providers > Email**: provider on. **"Confirm email"** is **off for development**. With it on, sign-up shows "Check your email" and the password is set from the link on `/signup/complete`. Turn it back **on** before a public launch.
2. **Authentication > URL Configuration**: Site URL `http://localhost:3000` (the production URL once deployed); Redirect URLs `http://localhost:3000/auth/callback`, `http://localhost:3002/auth/callback` and `https://<your-site>/auth/callback`.
3. **Authentication > Emails > SMTP Settings**: the built-in sender only delivers to project team members, a few emails per hour, and refuses test domains. Forgot-password and email-change emails need a custom SMTP provider to reach real users.

Test accounts for local checks: copy `scripts/auth-test-accounts.example.json` to `scripts/auth-test-accounts.local.json` (git-ignored) with throwaway values.

Verified on localhost (2026-11-24):

- A guest scanned a garment, signed up, and the piece stayed (same user id, no longer anonymous).
- Log out started an empty guest; logging back in showed the account's piece.
- The log-in warning for a guest with saved pieces; Cancel keeps what was typed. One generic error for a wrong password.
- Forgot password always answers "If an account exists, we've sent a link". The reset link (generated on the server, since the built-in sender refuses test domains) went through `/auth/callback` to `/reset-password`; afterwards the old password was refused and the new one worked.
- Display name (trimmed; the nav updated), password change (a wrong current password changes nothing), email change applied through its confirmation link.
- Upgrade and Cancel flipped `is_premium` with no payment; a guest's upgrade was refused (403).
- Delete account removed the user, profile, scans, garments, activity and Storage photos.
- At 390 px the account pages have no horizontal scroll and every input is labelled.
- Not verified: email delivery itself (needs SMTP, setting 3).
