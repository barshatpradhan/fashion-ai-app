# Garment Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Incomplete closet pieces (cut off or hidden by arms or tops in the photo) show an AI-completed version of the same garment in the closet and on the WOS figure. This happens automatically when the scan reports the piece as incomplete, or on demand with a button.

**Architecture:**
- The scan's vision answer gains `incomplete: boolean`.
- A new `lib/ai/garmentComplete.ts` redraws the cut-out complete with the OpenAI image editor, then cuts the drawing out with SAM 3, mirroring `lib/ai/shoeFront.ts`.
- The closet stores the result in the new `garments.complete_path` column. It fills it on `save_scan` when the scan says `incomplete`, or through a new `complete` action.
- The UI prefers the completed image when one exists.

**Tech Stack:** Next.js route handlers, Supabase (Postgres and Storage), zod, sharp, the OpenAI images edit API, fal SAM 3, Vitest with Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-03-garment-completion-design.md`

## Global Constraints

- Results show in the closet room, the Reworked originals rail and on the WOS figure only. The result page, scan reading, history and recipes keep the real photo.
- A good photo is never silently replaced. Automatic completion runs only when the scan says `incomplete: true`.
- Label copy, exactly: `Completed by AI from your photo`. Buttons, exactly: `Complete this piece`, `Redo`, `Show my photo` / `Show completed`.
- The CONCEPT badge is never used for completed pieces.
- Shoes and accessories are never completed automatically. The button appears only on clothing, photo pieces (`imageKind === 'photo'`) whose slot is not shoes.
- Any failure in completion leaves the piece with its real cut-out. A completion failure never fails an add.
- Pieces scanned before this change (no `incomplete` value) count as `incomplete: false`.
- The manual `complete` action spends one Upload, like any add (plan call: it bounds the paid calls). On failure the Upload is refunded through `withUpload`.

## Review Focus

1. **Redo with an existing completed image:** the old `complete_path` object is removed from Storage after the new one is stored, never before. If the new drawing fails, the old one stays.
2. **Deleting a completed piece** removes its `complete_path` object along with the photo and cut-out.
3. **An old scan whose vision JSON has no `incomplete` key** parses to `false`, and `save_scan` does not call `complete`.
4. **A `complete` request for another user's garment, a shoe, an accessory or a concept piece** is refused (404 or 400), spends no Upload and calls no AI.
5. **The time budget:** `save_scan` plus completion must fit the route's `maxDuration = 60`. `completeGarment` is capped at 45 s overall and returns null on timeout.

---

### Task 1: Vision reports `incomplete`

**Files:**
- Modify: `lib/ai/visionSchema.ts` (the `visionSchema` object)
- Modify: `lib/ai/schemas.ts` (`OPENAI_VISION_SCHEMA`)
- Modify: `lib/ai/prompts.ts` (`VISION_PROMPT`)
- Test: `tests/ai/visionSchema.test.ts`

**Interfaces:**
- Produces: `VisionResult['incomplete']: boolean`. It is always present after `parseVision`.

- [ ] **Step 1: Write the failing tests** in `tests/ai/visionSchema.test.ts`:
  - `incomplete: true` and `"true"` parse to `true`.
  - A missing key, `null` or `"maybe"` parse to `false`.
  - `OPENAI_VISION_SCHEMA.properties.incomplete` equals `{ type: 'boolean' }` and is in `required`.
  - `VISION_PROMPT` matches `/"incomplete"/` and `/hidden behind arms, hands or another garment/`.
- [ ] **Step 2:** Run `npx vitest run tests/ai/visionSchema.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - In `visionSchema`, add `incomplete: z.unknown().optional().transform((v) => v === true || (typeof v === 'string' && lc(v) === 'true'))`.
  - In `OPENAI_VISION_SCHEMA`, add `incomplete: { type: 'boolean' }`.
  - In `VISION_PROMPT`, add this rule: `- "incomplete": true if part of the garment is missing from view: cut off by the photo's edge, hidden behind arms, hands or another garment, or chopped; otherwise false.` Also add `incomplete (boolean)` to the "Return JSON with keys" list.
- [ ] **Step 4:** Run `npx vitest run tests/ai`. Expected: all PASS. Fix any fixture that builds a full `VisionResult` by adding `incomplete: false`, and run `npx tsc --noEmit -p .` until it is clean.
- [ ] **Step 5:** Commit `feat(vision): the scan says when part of the garment is missing from view`.

### Task 2: `lib/ai/garmentComplete.ts`

**Files:**
- Create: `lib/ai/garmentComplete.ts`
- Test: `tests/ai/garmentComplete.test.ts`

**Interfaces:**
- Produces:
  - `export const COMPLETE_PROMPT: string`
  - `export type GarmentCompleteDeps = { draw: (squarePng: Uint8Array, prompt: string) => Promise<Uint8Array>; cut: (jpeg: Uint8Array, prompt: string) => Promise<Uint8Array | null>; timeoutMs?: number }`
  - `export async function completeGarment(cutout: Uint8Array, name: string, deps: GarmentCompleteDeps): Promise<Uint8Array | null>`
  - `export async function defaultGarmentComplete(): Promise<((cutout: Uint8Array, name: string) => Promise<Uint8Array | null>) | undefined>`. It returns undefined when `FAL_KEY` or `OPENAI_API_KEY` is missing.

- [ ] **Step 1: Write the failing tests**, modelled on `tests/ai/shoeFront.test.ts`:
  - `draw` receives a 1024×1024 PNG with `COMPLETE_PROMPT`. `cut` receives a JPEG and the garment name lower-cased (`'Jeans'` becomes `'jeans'`, `''` becomes `'garment'`, via `closetPrompt([], name)`). The cut result is returned.
  - `COMPLETE_PROMPT` matches `/exact same garment/`, `/complete/`, `/laid flat/`, `/front/`, `/same colours, fabric, texture, print and details/` and `/no people, no hands, no hangers, no text/`.
  - The function returns null when `draw` throws, when `cut` returns null, or when `draw` never resolves with `timeoutMs: 10`.
- [ ] **Step 2:** Run `npx vitest run tests/ai/garmentComplete.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.**
  - Follow `shoeFrontView`: fit the cut-out to 80% of a white 1024 square, `draw`, flatten to a JPEG at quality 92, then `cut`.
  - Race the whole pipeline against `deps.timeoutMs ?? 45_000` and return null on timeout or on any throw, with `console.warn('garment completion failed', err)`.
  - `defaultGarmentComplete` copies `defaultShoeFront`, using the file name `garment.png`.
  - Set `COMPLETE_PROMPT` to exactly: `'Show the exact same garment as in this picture, complete and whole, laid flat and seen from the front. Fill in any part that is cut off or hidden, following the visible cloth. Keep the same colours, fabric, texture, print and details; add nothing new. Plain white background, no people, no hands, no hangers, no text.'`
- [ ] **Step 4:** Run `npx vitest run tests/ai/garmentComplete.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ai): complete a cut-off garment from its cut-out`.

### Task 3: Store and serve completed pieces

**Files:**
- Create: `supabase/migrations/0020_garment_complete.sql`
- Modify: `lib/db/closet.ts`
- Modify: `app/api/closet/route.ts` (the comment on `maxDuration` only; the value stays 60)
- Test: `tests/api/closet.test.ts`, and `tests/db/migrations.test.ts` if it lists migrations

**Interfaces:**
- Consumes: `VisionResult['incomplete']` (Task 1) and the `defaultGarmentComplete()` function shape (Task 2).
- Produces:
  - `GarmentRow.completePath?: string | null`
  - `ClosetGarment.completeUrl?: string | null`
  - `ClosetRepo.setComplete(garmentId: string, path: string | null): Promise<void>`
  - `ClosetDeps.complete?: (cutout: Uint8Array, name: string) => Promise<Uint8Array | null>`
  - The POST body `{ action: 'complete', garmentId }` returns `{ garmentId }` on 200.

- [ ] **Step 1: Write the migration.** It runs `alter table public.garments add column if not exists complete_path text;` and `notify pgrst, 'reload schema';`, with a header comment in the style of `0019`.
- [ ] **Step 2: Write the failing tests** in `tests/api/closet.test.ts`. Add `setComplete` to the test `world()` repo, and add a `describe('complete')` block:
  - **`save_scan` with an incomplete scan:** given `vision({ incomplete: true })`, `deps.complete` is called once with the downloaded cut-out and `'Shirt'`. The stored garment's `completePath` matches `` new RegExp(`^${U}/.+-complete\\.png$`) `` and `upload` was called with that path and `'image/png'`.
  - **`save_scan` with a complete or old scan:** given `incomplete: false`, or a vision with no `incomplete` key, `deps.complete` is not called and `completePath` is null.
  - **`save_scan` when completion fails:** if `complete` returns null, the add still returns 200 and `completePath` is null.
  - **`save_scan` for shoes:** a scan whose type is sneakers does not call `complete`.
  - **`complete` on a clothing photo piece:** it returns 200, spends one Upload and sets `completePath`.
  - **`complete` as a redo:** the previous `completePath` is in `removeObjects` after the new one is set. If `complete` returns null, the old `completePath` is kept, nothing is removed and the Upload is refunded.
  - **`complete` refusals:** another user's garment returns 404. An accessory, a concept piece or a shoe returns 400. None of these spends an Upload or calls `complete`.
  - **`delete`:** deleting a piece with `completePath` puts that path in `removeObjects`.
  - **`GET`:** `completeUrl` is the signed URL of `completePath`, or null when there is none.
- [ ] **Step 3:** Run `npx vitest run tests/api/closet.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement in `lib/db/closet.ts`.**
  - Add `completePath` to `GarmentRow`, `GARMENT_COLS`, `toGarmentRow` and `insertGarment` (`complete_path`). Add `setComplete` to the repo (it updates `complete_path`).
  - Add `completedPath(userId, deps, cutoutPath, name): Promise<string | null>`, shaped like `shoeFrontPath`. It uses the file name `${userId}/${randomUUID()}-complete.png`.
  - In `saveScan`, inside `withUpload`, set `completePath` when `scan.vision.incomplete === true` and `knownSlotFor('clothing', name + tags) !== 'shoes'`.
  - Add `completePiece(userId, b, deps)`:
    - Check ownership (404), then `category === 'clothing'`, `imageKind === 'photo'`, a `cutoutPath` and not shoes (otherwise `bad()`).
    - Inside `withUpload`, compute `completedPath`. If it is null, return `fail(503, SCAN_ERRORS.aiBusy)` so the Upload is refunded.
    - Otherwise call `setComplete`, then remove the old path. Wire it as `case 'complete'`.
  - In `deleteGarment`, add `g.completePath` to `paths`. In `loadCloset`, sign `completePath` and return `completeUrl`.
  - In `defaultClosetDeps`, add `complete` the same way as `shoeFront`, using `defaultGarmentComplete`.
- [ ] **Step 5:** Run `npx vitest run tests/api tests/db/migrations.test.ts` and `npx tsc --noEmit -p .`. Expected: all PASS and the typecheck is clean.
- [ ] **Step 6:** Commit `feat(closet): store an AI-completed picture for incomplete pieces`.

### Task 4: Show completed pieces in the closet and WOS

**Files:**
- Modify: `components/ClosetRoom.tsx` (the piece figure and `ZoomedPiece`)
- Modify: `components/closetRoom.module.css` (only what the label and buttons need)
- Modify: `components/ClosetRail.tsx` (the image source only)
- Modify: `components/LooksCarousel.tsx:186-195`
- Modify: `app/closet/page.tsx` (an `onComplete` handler)
- Test: `tests/components/ClosetRoom.test.tsx`, `tests/components/ClosetRail.test.tsx`, plus a LooksCarousel or ModelFigure test if one exists, otherwise `tests/components/LooksCarousel.test.tsx`

**Interfaces:**
- Consumes: `ClosetGarment.completeUrl` (Task 3) and the POST `{ action: 'complete', garmentId }`.
- Produces: `ClosetRoom` props become `{ garments; onDelete?; onComplete?: (id: string) => Promise<void> }`.

- [ ] **Step 1: Write the failing tests.**
  - **Room view:** a garment with `completeUrl` renders its room figure image with `src` equal to `completeUrl`. Without one, the figure uses `imageUrl`.
  - **Zoomed view of a completed piece:** it shows the text `Completed by AI from your photo` and a `Show my photo` button. Clicking the button shows `imageUrl` and changes the label to `Show completed`. A `Redo` button calls `onComplete(id)`.
  - **Zoomed view of a clothing photo piece with no `completeUrl`:** it shows `Complete this piece`, which calls `onComplete(id)` and shows `Completing…` while it is pending.
  - **Pieces that get no button:** an accessory, a concept piece or a shoe shows no complete button.
  - **ClosetRail:** a `completeUrl` is the image it shows.
  - **WOS figure:** a non-shoe piece with `completeUrl` gets `imageUrl: completeUrl`. A shoe keeps `imageUrl` and `frontUrl`.
- [ ] **Step 2:** Run `npx vitest run tests/components`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Use a local `shown = g.completeUrl ?? g.imageUrl` in both components.
  - The zoomed view has a `showPhoto` state that resets when the piece changes, and a `completing` state with an error line: `We could not complete this piece. Please try again.`
  - The closet page's `onComplete` posts `{ action: 'complete', garmentId }`, throws on non-200 (the same pattern as `onDelete`), sets the notice `Piece completed.` and refreshes.
  - In LooksCarousel, set `imageUrl: (slot !== 'shoes' && g?.completeUrl) || g?.imageUrl || null`.
- [ ] **Step 4:** Run `npx vitest run tests/components` and `npx tsc --noEmit -p .`. Expected: all PASS and the typecheck is clean.
- [ ] **Step 5:** Commit `feat(closet): show completed pieces, with a button to complete or redo one`.

### Task 5: Full check

- [ ] **Step 1:** Run `npx vitest run` and `npx tsc --noEmit -p .`. Expected: all PASS.
- [ ] **Step 2:** Apply `0020_garment_complete.sql` to Supabase. This is an owner step, needed before deploy; note it in the handoff and don't run it against production unasked.
- [ ] **Step 3:** Update `docs/superpowers/specs/2026-12-03-garment-completion-design.md` only if an implementation call changed something in it. Commit `docs: garment completion spec and plan`.
