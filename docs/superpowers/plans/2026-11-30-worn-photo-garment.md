# Worn Photos: Keep the Garment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a photo shows a person wearing clothes, the phone keeps only the chosen garment, for what is saved and for what the AI scan reads, and the original photo is never uploaded.

**Architecture:** A clothing-segmentation model (`Xenova/segformer_b2_clothes` via `@huggingface/transformers`) runs in a Web Worker and returns a per-pixel label map. Pure functions turn the label map into "worn or not", the garments on offer, and a mask; the mask makes a transparent PNG cut-out and a garment-on-white JPEG. One shared function, `prepareGarmentPhoto`, runs this for the scan page, the closet upload and "I made this", asking the person through two callbacks (which piece; upload anyway). Photos without a person keep today's imgly cut-out.

**Tech Stack:** Next.js 15 (client components, Web Worker via `new URL(..., import.meta.url)`), TypeScript, `@huggingface/transformers@4.3.2` (new, exact pin), Vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-11-30-worn-photo-garment-design.md`

## Global Constraints

- For a worn photo the original photo is **never uploaded**; only the garment-on-white JPEG (`imagePath`) and the transparent PNG (`cutoutPath`).
- Nothing generative; no server-side image processing; `/api/analyze` contract unchanged (`{ imagePath, cutoutPath, imageHash }`, `imageHash` = SHA-256 of the uploaded JPEG bytes).
- Model download wait: up to **90 s** (step text "Getting ready…"), not counted against processing. Clothing model processing timeout: **20 s**. Today's imgly timeout stays 12 s.
- Speed: at most about **2 s** added on a mid-range phone for a photo without a person; inference in a worker on a copy downscaled to about **512 px**.
- Chips and names: upper-clothes "Top", dress "Dress", skirt "Skirt", pants "Trousers", hat "Hat", scarf "Scarf", bag "Bag", belt "Belt"; never shoes or sunglasses; ordered by size, largest first; skipped when only one.
- Chips by context: scan = all; closet clothing = Top/Dress/Skirt/Trousers; closet accessory = Hat/Scarf/Bag/Belt; "I made this" = clothing.
- Copy (exact): hint under chips "Wearing layers? We'll read the outer piece."; no garment "We couldn't find a garment to keep. Try a photo with the piece more in view."; fallback prompt "We couldn't separate the garment from you in this photo. Upload it as it is?" with buttons "Upload anyway" and "Choose another photo".
- Licence gate: the model's licence text and its training dataset's terms must allow commercial use; if not, stop and report before anything ships.

## Review Focus

- A worn photo where the chosen garment is tiny or mostly hidden → "couldn't find a garment" message, nothing uploaded. Test in Task 2.
- The person cancels the chooser or the "Upload anyway?" prompt → nothing is uploaded, the form is usable again. Test in Task 5.
- Re-uploading the same worn photo and choosing the same piece → same `imageHash` (free cache hit). Test in Task 3.
- The worker crashes or the model download fails mid-way → the fallback prompt, never a hang. Test in Task 4.
- A worn photo in the closet's later re-cut (`cutOutSavedPhoto`) → the person is never kept; when the model fails the photo is left as it is. Test in Task 6.

---

### Task 1: Licence check and dependency

**Files:**
- Create: `docs/models.md` (what the model is, its licence, the dataset's terms, links, date checked)
- Modify: `package.json` (`"@huggingface/transformers": "4.3.2"`)

- [ ] **Step 1:** Open the model's licence (`https://huggingface.co/mattmdjaga/segformer_b2_clothes`, its LICENSE or linked licence; and `https://huggingface.co/Xenova/segformer_b2_clothes`) and the dataset's terms (`mattmdjaga/human_parsing_dataset` and the ATR source it names). Record what each says in `docs/models.md`, with URLs and the date.
- [ ] **Step 2:** If either does not allow commercial use, **stop**: report to the owner and do not continue with later tasks.
- [ ] **Step 3:** Read the model's `config.json` `id2label` and record it in `docs/models.md`. Expected: 0 Background, 1 Hat, 2 Hair, 3 Sunglasses, 4 Upper-clothes, 5 Skirt, 6 Pants, 7 Dress, 8 Belt, 9 Left-shoe, 10 Right-shoe, 11 Face, 12 Left-leg, 13 Right-leg, 14 Left-arm, 15 Right-arm, 16 Bag, 17 Scarf. If it differs, Task 2 uses the recorded ids.
- [ ] **Step 4:** `npm install @huggingface/transformers@4.3.2 --save-exact`; run `npx tsc --noEmit -p .` and `npm run build` → pass (nothing imports it yet).
- [ ] **Step 5: Commit** `chore: clothing segmentation model licence check and dependency`.

### Task 2: Label map → worn, garments, mask (pure)

**Files:**
- Create: `lib/image/garmentMask.ts`
- Test: `tests/image/garmentMask.test.ts`

**Interfaces:**
- Produces:
  - `type GarmentGroup = 'top' | 'dress' | 'skirt' | 'trousers' | 'hat' | 'scarf' | 'bag' | 'belt'`
  - `type PieceContext = 'scan' | 'clothing' | 'accessory' | 'made'`
  - `type LabelMap = { labels: Uint8Array; width: number; height: number }`
  - `const GROUP_NAMES: Record<GarmentGroup, string>` ("Top", "Dress", "Skirt", "Trousers", "Hat", "Scarf", "Bag", "Belt")
  - `const PERSON_MIN_SHARE = 0.02`, `const GARMENT_MIN_SHARE = 0.03` (tunable in Task 8)
  - `analyseLabels(map: LabelMap, context: PieceContext): { worn: boolean; groups: { group: GarmentGroup; share: number }[] }` — `worn` when face+hair+arms+legs share ≥ PERSON_MIN_SHARE; `groups` = groups allowed in `context` with share ≥ GARMENT_MIN_SHARE, largest first.
  - `garmentAlpha(map: LabelMap, group: GarmentGroup): Uint8ClampedArray` — 255 inside the group, 0 outside, holes smaller than ~0.1% of the image filled, a 1–2 px soft edge.

- [ ] **Step 1: Failing tests** (label maps built by hand in the test, e.g. 100×100):
  - no face/skin labels → `worn: false`;
  - face + arms + an upper-clothes region of 30% and pants of 20% → `worn: true`, `groups` = `[{top, .3}, {trousers, .2}]` in that order (scan context);
  - same map in `accessory` context → `groups: []`; in `clothing` → top, trousers; hat+bag map in `accessory` → hat, bag by size;
  - shoes (9, 10) and sunglasses (3) never appear;
  - a garment at 1% → not offered;
  - `garmentAlpha` for `top`: 255 inside the region, 0 on face pixels, a 3-pixel hole inside the region filled, edge pixels between 0 and 255.
- [ ] **Step 2: Run** `npx vitest run tests/image/garmentMask.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(image): label map to worn, garments and mask`.

### Task 3: Mask → cut-out PNG and garment-on-white JPEG

**Files:**
- Modify: `lib/image/garmentMask.ts` (pixel functions), `lib/image/crop.ts` (reuse `contentBox`)
- Test: `tests/image/garmentMask.test.ts`

**Interfaces:**
- Consumes: Task 2 `garmentAlpha`, `LabelMap`.
- Produces:
  - `scaleAlpha(alpha: Uint8ClampedArray, from: { width: number; height: number }, to: { width: number; height: number }): Uint8ClampedArray` (bilinear; the model runs at ~512 px, the photo is larger).
  - `composeGarment(rgba: Uint8ClampedArray, alpha: Uint8ClampedArray, width: number, height: number): { cutout: Uint8ClampedArray; onWhite: Uint8ClampedArray; box: Box }` — `cutout` = rgba with alpha applied; `onWhite` = colour blended over #ffffff, alpha 255; `box` = `contentBox` of the alpha (both images are cropped to it by the caller).
  - `cutGarment(jpeg: Blob, map: LabelMap, group: GarmentGroup, io?: PixelIO): Promise<{ cutout: Blob /* image/png */; garmentJpeg: Blob; hash: string }>` — decodes the photo, scales the mask, composes, crops both to `box`, encodes PNG and JPEG (quality `JPEG_QUALITY` from prepare.ts), hashes the JPEG bytes with the same SHA-256 as `prepareImage`. `PixelIO` = injectable decode/encode/sha256 (follow `ImageIO` in prepare.ts).

- [ ] **Step 1: Failing tests:** `composeGarment` keeps colour where alpha 255, makes white where alpha 0 in `onWhite`, transparent in `cutout`, blends half-alpha edge pixels; `box` hugs the garment; `scaleAlpha` 2× keeps the region in the same place; `cutGarment` with a fake `io`: same inputs twice → same `hash`; different group → different hash; output types `image/png` and `image/jpeg`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/image` → PASS.
- [ ] **Step 5: Commit** `feat(image): cut the chosen garment to a PNG and a white-backed JPEG`.

### Task 4: The clothing model (worker, download wait, timeouts)

**Files:**
- Create: `lib/image/clothesModel.ts`, `lib/image/clothes.worker.ts`
- Test: `tests/image/clothesModel.test.ts`

**Interfaces:**
- Produces:
  - `const CLOTHES_DOWNLOAD_TIMEOUT_MS = 90_000`, `const CLOTHES_RUN_TIMEOUT_MS = 20_000`, `const CLOTHES_MODEL = 'Xenova/segformer_b2_clothes'`, `const SEGMENT_EDGE = 512`.
  - `type ClothesRunner = { ready(): Promise<void>; run(jpeg: Blob): Promise<LabelMap> }` (the worker behind a small message protocol).
  - `preloadClothesModel(runner?: ClothesRunner): Promise<void>` — never throws.
  - `segmentClothes(jpeg: Blob, opts?: { runner?: ClothesRunner; onWaiting?: () => void; downloadMs?: number; runMs?: number }): Promise<LabelMap | null>` — waits for `ready()` up to `downloadMs` (calls `onWaiting` if not ready at once), then `run()` up to `runMs`; null on any error or timeout (logs a warning).
- Worker: loads `pipeline('image-segmentation', CLOTHES_MODEL, { device: 'webgpu' })` and falls back to `'wasm'`; quantized weights; downscales so the long edge is `SEGMENT_EDGE`; turns the per-label masks into one `LabelMap` (label id per pixel) and posts it back as a transferable buffer.

- [ ] **Step 1: Failing tests** with a fake runner: ready at once → returns its map and never calls `onWaiting`; ready after a delay → `onWaiting` called once, map returned; `ready()` slower than `downloadMs` → null; `run()` slower than `runMs` → null; `run()` throws → null; `ready()` rejects (download failed) → null; preload swallows errors.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `clothesModel.ts` (the default runner creates the worker lazily, once) and the worker.
- [ ] **Step 4: Run** → PASS; `npm run build` → PASS (the worker bundles).
- [ ] **Step 5: Commit** `feat(image): clothing segmentation model in a worker`.

### Task 5: `prepareGarmentPhoto` and the chooser

**Files:**
- Create: `lib/image/garmentPhoto.ts`, `components/PiecePrompt.tsx`
- Test: `tests/image/garmentPhoto.test.ts`, `tests/components/PiecePrompt.test.tsx`

**Interfaces:**
- Consumes: Tasks 2–4; `prepareImage`, `removeBackground`, `cropToContent`.
- Produces:
  - `type Ask = { choosePiece(options: { group: GarmentGroup; name: string }[]): Promise<GarmentGroup | null>; confirmOriginal(): Promise<boolean> }`
  - `type GarmentPhoto = { jpeg: Blob; hash: string; cutout: Blob | null; worn: boolean }`
  - `class NoGarmentError extends Error` (message = the exact "couldn't find a garment" copy)
  - `prepareGarmentPhoto(file: File, context: PieceContext, ask: Ask, onStep?: (s: string) => void, deps?): Promise<GarmentPhoto | null>` — null when the person cancels. Flow (spec §5.1): prepare → segment (step "Getting ready…" via `onWaiting`, else "Finding the garment") → not worn: imgly path exactly as today (`worn: false`, original jpeg + hash) → worn + 0 groups: throw `NoGarmentError` → 1 group: cut it → several: `choosePiece` (null → return null) → cut → `cutoutLooksBroken` on the cut → treat as failure. Failure (segment null or broken cut): `confirmOriginal()`; false → null; true → today's imgly path.
  - `PiecePrompt` component: `{ kind: 'choose'; options; onPick(group); onCancel() } | { kind: 'original'; onUpload(); onCancel() }` rendering the exact copy and `ui.choice` chips; the hint line under the chips.

- [ ] **Step 1: Failing tests** (`garmentPhoto.test.ts`, fakes for every dep): not worn → imgly cut-out, original jpeg and hash, `choosePiece` never called; worn + one group → no chooser, `jpeg` = garment JPEG, `hash` = its hash, `worn: true`; worn + two → chooser gets `[{top,'Top'},{trousers,'Trousers'}]`, picking trousers cuts trousers; chooser cancelled → null and no cut; worn + none → `NoGarmentError`; segment null → `confirmOriginal`; declined → null; accepted → imgly path; broken cut → `confirmOriginal`; download wait → `onStep('Getting ready…')`. `PiecePrompt.test.tsx`: chips in given order with the hint; tapping "Trousers" calls `onPick('trousers')`; original prompt shows the exact copy and both buttons.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(image): prepare a garment photo, asking which piece`.

### Task 6: Use it everywhere a photo is uploaded

**Files:**
- Modify: `app/scan/page.tsx` (use `prepareGarmentPhoto` with context `scan`; preload the clothing model next to `preloadBackgroundRemoval`; render `PiecePrompt`; `NoGarmentError` → its message), `lib/ui/closetClient.ts` (`uploadPhoto(file, context, ask, onStep)`; worn photo uploads `garment.jpg` + cut-out only; `cutOutSavedPhoto(garmentId, photoUrl, category)` segments first: worn → cut the largest allowed group without asking; not worn → imgly as today; segment null → leave the photo, return null), `app/closet/page.tsx` (context from `mode`; preload on open; pass category to `cutOutSavedPhoto`), `components/MadeThis.tsx` (context `made`; preload on open)
- Test: `tests/ui/ScanCapture.test.tsx`, `tests/ui/closetClient.test.ts` (create), `tests/components/MadeThis.test.tsx` (extend or create)

**Interfaces:**
- Consumes: Task 5 `prepareGarmentPhoto`, `Ask`, `PiecePrompt`, `NoGarmentError`; Task 4 `preloadClothesModel`.

- [ ] **Step 1: Failing tests:** scan: a worn photo with two garments shows the chips, picking one uploads exactly two objects (`<id>.jpg` = garment JPEG, `<id>-cutout.png`) and posts `imageHash` = the garment hash; cancelling uploads nothing and re-enables the form. closetClient: worn photo → `paths` has no original; `uploadPhoto` passes `clothing`/`accessory` through; `cutOutSavedPhoto` on a worn photo cuts the largest allowed group; segment failure → returns null and uploads nothing. MadeThis: a worn remake photo uses context `made`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` → PASS; `npx tsc --noEmit -p .`; `npm run build` → PASS.
- [ ] **Step 5: Commit** `feat: worn photos keep only the garment on scan, closet and I made this`.

### Task 7: The scan reads the outer layer

**Files:**
- Modify: `lib/ai/prompts.ts` (`VISION_PROMPT`)
- Test: `tests/ai/visionFibre.test.ts` (or a new `tests/ai/visionPrompt.test.ts`)

- [ ] **Step 1: Failing test:** `VISION_PROMPT` contains the rule "When garments are layered, describe only the outermost, most visible garment" (type, fabric, fibre and colours of that piece only).
- [ ] **Step 2: Run** → FAIL. **Step 3:** add the rule. **Step 4:** run `tests/ai` → PASS.
- [ ] **Step 5: Commit** `feat(vision): layered garments read as the outer piece`.

### Task 8: Tune and check on a real phone-sized photo

- [ ] **Step 1:** Dev server (`npm run dev -- -p 3001`), signed in. With three worn photos supplied by the owner (one top + trousers, one dress, one jacket over a tee) and the existing flat-lay fixtures: check worn detection, chips and order, the cut (no face, no skin), the hint, and that flat-lays look exactly as before. Adjust `PERSON_MIN_SHARE` / `GARMENT_MIN_SHARE` only if a photo is misjudged; record any change in the commit body.
- [ ] **Step 2:** Time a flat-lay scan with the browser's mobile emulation (4× CPU throttle): added time ≤ about 2 s once the model is loaded. If not, switch to `Xenova/segformer_b0_clothes` and repeat; record the result.
- [ ] **Step 3:** One real scan of a worn photo (one AI call, about $0.01) to confirm the result page shows the garment alone and the AI reads the chosen piece.
- [ ] **Step 4: Commit** any threshold change and add a "Worn photos" note to `docs/DEMO-DAY.md` (first use downloads the model; no migration needed).
