# Fabric Recognition and Fabric Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scan names the fabric and the fibre separately from larger checked lists, the care label settles the fibre, off-list fabrics still get a name, and every fabric and fibre has a profile whose history shows only when reviewed and sourced.

**Architecture:** Two vocabularies (`FIBRES`, a larger `FABRICS`) replace the single 20-word list everywhere it is used. The vision schema gains `fibre_guess` and `fabric_seen_as`; old scans are mapped at read time (a fabric value that is now a fibre becomes the fibre). A new `POST /api/care-label` reads a label photo sent as bytes (not stored), saves the reading in `ai_outputs` and the fibre on the scan. Profiles extend `kb_fabrics`. One migration (`0015`).

**Tech Stack:** Next.js 15 App Router, TypeScript, Vitest (+ jsdom for components), Supabase Postgres, OpenAI structured outputs / Gemini (via `lib/ai/provider.ts`), zod.

**Spec:** `docs/superpowers/specs/2026-11-30-fabric-recognition-design.md`

## Global Constraints

- History is shown only for **reviewed** rows with **at least two sources from different hostnames** (ignoring `www.`); the AI never writes history or facts at scan time.
- No runtime calls to outside sites or databases; no new image model; no new libraries.
- Every word lives in exactly one of `FIBRES`, `FABRICS`, `NAMED_STYLES`, the pattern tags. Seersucker stays a Named Style; houndstooth stays a pattern tag.
- All of today's 20 `FABRICS` words still exist (each in `FIBRES` or `FABRICS`); nothing stored is rewritten.
- The garment reading stays under about 10 s; one vision call per scan (no extra AI call).
- Care label: accounts only (`403 account_required` for guests); counts against the **same daily cap of 20** as scans (`DAILY_SCAN_CAP`); the label photo is not stored, the reading is (`ai_outputs.kind = 'care_label'`).
- Knowledge-base rows import as drafts; only `kb:review` publishes; original plain-language wording; no shopping, prices or brands.
- The fibre line on the result page: `<Fabric> · <Fibre>`; label fibre marked "from the care label"; low-confidence fibre shows "Read the care label to be sure"; off-list fabric shows `<name> (AI reading)`.

## Review Focus

- A photo that is not a care label, or an unreadable one → the fibre is unchanged and the user sees a clear message (no partial write). Test in Task 7.
- A label with no percentages ("cotton / polyester") or percentages not summing to 100 → fibres ranked in printed order / by percent; never a crash. Test in Task 4.
- Old scans whose fabric was `polyester blend`, `knit`, `cotton` → `polyester blend` and `cotton` become the fibre, `knit` stays the fabric; old corrections the same. Test in Task 5.
- A guest, or a user at the daily cap, calling the care label → 403 / 429 and no AI call. Test in Task 7.
- `/api/correct` with a fabric that is now a fibre ("cotton" as `fabric`), or a fibre not on the list → 400, nothing written. Test in Task 6.

---

### Task 1: Two vocabularies

**Files:**
- Modify: `lib/domain/vocabulary.ts`
- Create: `lib/domain/material.ts`
- Test: `tests/domain/vocabulary.test.ts`

**Interfaces:**
- Produces: `FIBRES: readonly string[]` (about 15), `FABRICS: readonly string[]` (about 45), both in `GENERIC_TAGS`; `isFibre(w: string): boolean`, `isFabric(w: string): boolean`; `splitLegacyFabric(value: string | null | undefined): { fabric: string | null; fibre: string | null }` (a value that is a fibre → `{ fabric: null, fibre }`; a fabric → `{ fabric, fibre: null }`; anything else → both null).

- [ ] **Step 1: Write the failing tests**

```ts
it('every one of the old 20 words survives in exactly one of FIBRES / FABRICS', () => {
  for (const w of ['cotton','linen','silk','wool','denim','polyester','polyester blend','nylon','rayon','viscose','chiffon','satin','cashmere','leather','knit','velvet','corduroy','fleece','jersey','tweed'])
    expect(Number(FIBRES.includes(w)) + Number(FABRICS.includes(w)), w).toBe(1);
});
it('no word is in two of FIBRES, FABRICS, NAMED_STYLES and the pattern tags', () => { /* pairwise intersections are empty */ });
it('seersucker stays a Named Style, houndstooth a pattern tag', () => {
  expect(FABRICS).not.toContain('seersucker'); expect(FABRICS).not.toContain('houndstooth');
});
it('lists are lowercase and sized', () => { expect(FIBRES.length).toBeGreaterThanOrEqual(15); expect(FABRICS.length).toBeGreaterThanOrEqual(40); });
it('splitLegacyFabric maps old values', () => {
  expect(splitLegacyFabric('cotton')).toEqual({ fabric: null, fibre: 'cotton' });
  expect(splitLegacyFabric('polyester blend')).toEqual({ fabric: null, fibre: 'polyester blend' });
  expect(splitLegacyFabric('knit')).toEqual({ fabric: 'knit', fibre: null });
  expect(splitLegacyFabric('nonsense')).toEqual({ fabric: null, fibre: null });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/domain/vocabulary.test.ts` → FAIL (exports missing).
- [ ] **Step 3: Implement** the lists in `vocabulary.ts` (FIBRES: cotton, linen, silk, wool, cashmere, alpaca, mohair, hemp, polyester, polyester blend, nylon, acrylic, viscose, rayon, lyocell, modal, elastane, leather; FABRICS: the spec §5.1 list) and the helpers in `material.ts`.
- [ ] **Step 4: Run** the new test and `npx tsc --noEmit -p .`. Fix every compile error the new lists cause by switching each `FABRICS` use that meant "fibre or fabric" to the right list (callers are rewritten in Tasks 3–10; for now only keep them compiling).
- [ ] **Step 5: Commit** `feat(vocab): separate FIBRES and FABRICS`.

### Task 2: Migration 0015 (storage)

**Files:**
- Create: `supabase/migrations/0015_fabric_profiles.sql`, `supabase/checks/0015_fabric_profiles.check.sql`

**Interfaces:**
- Produces (DB):
  - `kb_fabrics`: `material_kind text not null default 'fabric' check in ('fabric','fibre')`, `made text`, `recognise text`, `history text`, `history_sources jsonb` (array or null).
  - `scans`: `fibre_final text`, `fibre_source text check in ('vision','label','user')`, `label_composition jsonb`.
  - `corrections.field` allows `'fibre'`.
  - `ai_outputs.kind` allows `'care_label'`, and its shape check lets `care_label` carry `output` (like `vision`).
  - `save_scan(...)` gains `p_fibre_final text, p_fibre_source text` (drop and recreate; grants as before).

- [ ] **Step 1: Write the check script** (begin; `\i` the migration; assert the five changes exist; insert a `care_label` ai_output and a `fibre` correction for a temporary scan; rollback).
- [ ] **Step 2: Run** `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/0015_fabric_profiles.check.sql` → FAIL (file missing).
- [ ] **Step 3: Write the migration.** Additive only; the `kb_entries` view no longer exists (0014), so nothing else depends on these columns. Do **not** apply it to the live database.
- [ ] **Step 4: Run** the check script → all checks pass, `ROLLBACK`.
- [ ] **Step 5: Commit** `feat(db): 0015 fibre, care label and fabric profile columns`.

### Task 3: Vision reads fabric and fibre

**Files:**
- Modify: `lib/ai/visionSchema.ts` (zod + `VISION_RESPONSE_SCHEMA`), `lib/ai/schemas.ts` (`OPENAI_VISION_SCHEMA`), `lib/ai/prompts.ts` (`VISION_PROMPT`)
- Test: `tests/ai/visionSchema.test.ts`, `tests/ai/openaiProvider.test.ts`

**Interfaces:**
- Produces: `VisionResult` gains `fibre_guess?: { value: string; confidence: number; alternatives: string[] }` (value from `FIBRES` or `''`) and `fabric_seen_as?: string` (free text, lowercase, ≤ 40 chars, `''` when on-list). `fabric_guess.value` is now from `FABRICS`.

- [ ] **Step 1: Failing tests**: `parseVision` keeps a valid `fibre_guess` and `fabric_seen_as`; lowercases and trims them; drops a `fibre_guess.value` not in `FIBRES` to `''`; an old stored reading without `fibre_guess` still parses (field absent); `OPENAI_VISION_SCHEMA` lists `fibre_guess` (enum = FIBRES) and `fabric_seen_as` as required and closed; `VISION_PROMPT` contains both lists and the words "fabric" and "fibre".
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Prompt rule, in plain words: "fabric_guess is how the cloth is made (weave or knit: denim, chambray, jersey …); fibre_guess is what it is made of (cotton, wool, polyester …). If the fabric is clearly not on the list, put your own short name for it in fabric_seen_as and the closest listed fabric in fabric_guess; otherwise leave fabric_seen_as empty."
- [ ] **Step 4: Run** the two test files and `tests/ai` → PASS.
- [ ] **Step 5: Commit** `feat(vision): read fabric and fibre separately`.

### Task 4: Care-label reading returns a composition

**Files:**
- Modify: `lib/ai/prompts.ts` (`CARE_PROMPT`, `finishCareLabel`, `CareLabel`), `lib/ai/schemas.ts` (`OPENAI_CARE_SCHEMA`)
- Create: `lib/domain/careLabel.ts`
- Test: `tests/domain/careLabel.test.ts`, `tests/ai/openaiProvider.test.ts`

**Interfaces:**
- Produces: `CareLabel = { composition: { fibre: string; percent: number | null; listed: boolean }[]; text: string; isLabel: boolean }`; `mainFibre(label: CareLabel): string | null` (highest-percent **listed** fibre; with no percents, the first listed in printed order; null when none listed).

- [ ] **Step 1: Failing tests** in `careLabel.test.ts`:

```ts
expect(mainFibre(label([['cotton',98],['elastane',2]]))).toBe('cotton');
expect(mainFibre(label([['ramie',60],['cotton',40]]))).toBe('cotton');      // ramie not listed
expect(mainFibre(label([['cotton',null],['polyester',null]]))).toBe('cotton'); // printed order
expect(mainFibre(label([['ramie',100]]))).toBeNull();
expect(mainFibre(label([['polyester',40],['cotton',70]]))).toBe('cotton');    // sums need not be 100
```
and `finishCareLabel` keeps `listed` true only for `FIBRES` words, clamps percent to 0–100 or null, and sets `isLabel` from the model's answer.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** (schema: `{ is_label: boolean, composition: [{ fibre, percent|null }], text }`, strict).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(ai): care label reads the fibre composition`.

### Task 5: Effective material (fabric, fibre, source) for every scan

**Files:**
- Modify: `lib/domain/types.ts` (`Confirmed` gains `fibre?: string`), `lib/domain/corrections.ts` (field `'fibre'`), `lib/domain/material.ts`, `lib/domain/matching.ts` (scan tags), `lib/db/scans.ts` (save fibre on new scans), `lib/db/corrections.ts` (`StoredScan` gains `fibreFinal`, `fibreSource`, `labelComposition`)
- Test: `tests/domain/material.test.ts`, `tests/domain/matching.test.ts`, `tests/api/analyze.test.ts`

**Interfaces:**
- Produces: `Material = { fabric: string | null; fibre: string | null; fibreSource: 'vision' | 'label' | 'user' | null; seenAs: string | null; composition: CareLabel['composition'] | null }`; `effectiveMaterial(v: VisionResult, scan: { fabricFinal: string | null; fibreFinal: string | null; fibreSource: Material['fibreSource']; labelComposition: CareLabel['composition'] | null }, confirmed: Confirmed): Material`.
- Precedence: fibre = user correction > label > `scans.fibre_final` > `fibre_guess` > legacy fibre-word in the fabric fields (`splitLegacyFabric`); fabric = user correction (if a fabric) > `fabric_final` (if a fabric) > `fabric_guess.value` (if a fabric) > null.
- `saveScan` (via `save_scan`) passes `p_fibre_final = fibre_guess.value || null`, `p_fibre_source = 'vision'`.
- Matching scan tags: fabric and fibre both, when present.

- [ ] **Step 1: Failing tests**: the precedence table above (one `it` per rule); old scan `fabric_guess.value = 'cotton'`, no `fibre_guess` → `{ fabric: null, fibre: 'cotton', fibreSource: 'vision' }`; old `'knit'` → fabric knit; an old `fabric` correction to `'wool'` → fibre wool; `matchEntries` scan tags include both fabric and fibre (a fibre-tagged fabric note ranks).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `tests/domain tests/api` → PASS (existing matching snapshot still passes: the 33 original KB rows rank the same for the recorded scenarios).
- [ ] **Step 5: Commit** `feat(scan): effective fabric and fibre, old scans mapped at read time`.

### Task 6: Corrections for fabric and fibre

**Files:**
- Modify: `lib/db/corrections.ts` (`runCorrect`, repo `setFibreFinal`), `app/api/correct/route.ts` (unchanged contract, new field), `components/EditGarment.tsx`, `lib/ui/result.ts` (`fabricChoices` from `FABRICS` only)
- Test: `tests/api/correct.test.ts`, `tests/ui/result.test.ts`

**Interfaces:**
- Consumes: Task 5 `effectiveMaterial`.
- Produces: `/api/correct` accepts `field: 'fibre'` (value in `FIBRES`); `field: 'fabric'` value must be in `FABRICS`; the response body adds `material: Material`. `CorrectionRepo.setFibreFinal(scanId: string, fibre: string): Promise<void>` sets `fibre_final` and `fibre_source = 'user'`.

- [ ] **Step 1: Failing tests**: fibre correction stored (aiValue = current effective fibre) and `setFibreFinal` called; `fabric: 'cotton'` → 400 and nothing written; `fibre: 'ramie'` → 400; response includes `material`; `EditGarment` shows a Fabric select (FABRICS) and a Fibre select (FIBRES).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(correct): correct the fabric and the fibre`.

### Task 7: `POST /api/care-label`

**Files:**
- Create: `lib/db/careLabel.ts` (`runCareLabel`, `supabaseCareLabelRepo`), `app/api/care-label/route.ts`
- Modify: `lib/db/scans.ts` (`countSince` counts scans **plus** `ai_outputs` of kind `care_label` since the day start)
- Test: `tests/api/careLabel.test.ts`, `tests/api/careLabelRoute.test.ts`

**Interfaces:**
- Consumes: Task 4 `readCareLabel`, `mainFibre`; Task 5 `effectiveMaterial`; `DAILY_SCAN_CAP`, `isGuest`.
- Produces: request `{ scanId: string; image: string }` (base64 JPEG ≤ 2 MB decoded; the browser prepares it with `prepareImage`); `200 { material: Material; match: PublicMatch }`; errors `400 bad_request`, `403 account_required`, `404 not_found`, `422 not_a_label`, `429 daily_cap`, `503 ai_busy`. `CareLabelRepo` = `{ loadScan, listCorrections, countSince, saveReading(scanId, userId, reading: CareLabel, model: { provider, model }): Promise<void>, setLabelFibre(scanId, fibre: string | null, composition): Promise<void>, loadReviewedEntries, isPremium }`.
- Behaviour: guest → 403 before anything; not owner → 404; at cap → 429 with no AI call; `isLabel: false` or empty composition → 422 and nothing saved; otherwise save the reading, set `fibre_final = mainFibre(...)` (unchanged if null) with `fibre_source = 'label'` and `label_composition`, return the new material and match. The image is never written to storage.

- [ ] **Step 1: Failing tests** for each behaviour line above, with a fake repo and a fake `read` function (no AI calls).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** (route mirrors `app/api/correct/route.ts`; `maxDuration = 60`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(api): read the care label for the fibre`.

### Task 8: Profiles in the knowledge base

**Files:**
- Modify: `lib/kb/tables.ts` (fabrics table: columns `id,title,fabric,material_kind,tags,body,made,recognise,care,sewing_tips,cutting_tips,history,history_sources`), `lib/kb/review.ts`, `lib/kb/entries.ts`, `lib/domain/types.ts` (KbEntry gains `materialKind`, `made`, `recognise`, `history`, `historySources`), `lib/ui/result.ts` (`fabricNoteFor` → `materialNotes(notes, material): { fabric: KbEntry | null; fibre: KbEntry | null }`), `content/kb/README.md`
- Test: `tests/kb/tables.test.ts`, `tests/ui/result.test.ts`

**Interfaces:**
- Produces: fabrics payload detail keys = the new DB columns exactly; validation: `material_kind` `fabric` → `fabric` in `FABRICS`, `fibre` → in `FIBRES`; history without sources is an error; `history_sources` uses the existing source shape. Review: history present → needs ≥ 2 sources from different hostnames (reuse `sourceSites`).

- [ ] **Step 1: Failing tests**: a fibre profile and a fabric profile validate; `material_kind: fibre` with a fabric word fails; history with one source imports but `reviewBlocker` refuses it; the existing 20 rows of `fabrics.csv` still validate unchanged (empty new columns, `material_kind` defaulted from which list the word is in); `materialNotes` picks the fabric's and the fibre's profile.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; update the README's fabrics section.
- [ ] **Step 4: Run** `tests/kb tests/ui` → PASS.
- [ ] **Step 5: Commit** `feat(kb): fabric and fibre profiles with sourced history`.

### Task 9: Profile content

**Files:**
- Modify: `content/kb/fabrics.csv`
- Test: `tests/kb/content.test.ts`

- [ ] **Step 1: Failing test**: one fabrics.csv row per `FABRICS` and per `FIBRES` word; every new row has `made`, `recognise` and `care`; every row with `history` has ≥ 2 sources from different hostnames; no buying or price language.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Write the rows.** Keep the existing 20 rows' content unchanged (so reviewed rows stay reviewed); fill only their new empty columns if that does not alter existing columns. History first for denim, jersey, chambray, corduroy, tweed, flannel, gabardine, canvas, and only where two sources were opened and checked (record each source's URL and access date).
- [ ] **Step 4: Run** `tests/kb` → PASS, and `npm run kb:import -- --out .cache/kb/payload.json` → valid.
- [ ] **Step 5: Commit** `content(kb): profiles for every fabric and fibre` and list the new drafts and their sources in the commit body.

### Task 10: Result page

**Files:**
- Modify: `components/ResultView.tsx`, `components/result.module.css`, `lib/db/scans.ts` (analyze response adds `material: Material`)
- Create: `components/CareLabelButton.tsx`, `components/MaterialProfile.tsx`
- Test: `tests/ui/ResultView.test.tsx`, `tests/components/CareLabelButton.test.tsx`

**Interfaces:**
- Consumes: Task 5 `Material`, Task 7 endpoint, Task 8 `materialNotes`.
- Produces: the fibre line `<Fabric> · <Fibre>`; `(AI reading)` after an off-list fabric (`seenAs`); "from the care label" when `fibreSource === 'label'`; the composition list when present; "Read the care label to be sure" when the fibre came from vision with confidence < `FABRIC_CONFIRM_THRESHOLD`; a "Read the care label" button (file input → `prepareImage` → POST) that updates material and match in place and shows the error copy for 422/429/503; profile sections (made, recognise, care, sewing, history with sources) for reviewed profiles only.

- [ ] **Step 1: Failing tests**: each line of the Produces list; an old scan response without `material.fibre` renders only the fabric; history section absent for a profile without history; Concept badge and existing result tests unchanged.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**, reusing `ui.chip`, `ui.choice`, `ui.status` and the existing result styles.
- [ ] **Step 4: Run** the full suite `npx vitest run`, `npx tsc --noEmit -p .`, `npm run build` → all pass.
- [ ] **Step 5: Commit** `feat(result): fabric and fibre, care label, profiles`.

### Task 11: Live checks and handover

- [ ] **Step 1:** `AI_PROFILE=prod npm run ai:smoke` → all checks pass (vision now returns `fibre_guess`; care label returns a composition with `cotton` for `tests/fixtures/ai/care-label.jpeg`).
- [ ] **Step 2:** In the browser (dev server, a signed-in account): scan the striped tee → "Jersey · Cotton" (or similar), read `tests/fixtures/ai/care-label.jpeg` as the label → "from the care label", composition "100% cotton".
- [ ] **Step 3:** Update `docs/DEMO-DAY.md` migration list (0015 before deploy; `kb:import` after) and report: the drafts to review, which profiles have history and their sources, and that 0015 is not applied.
