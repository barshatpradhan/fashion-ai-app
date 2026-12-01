# Worn Photos: Tap the Garment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After picking a photo, the person can tap the garment they want; only that garment is uploaded (a transparent cut-out and the garment on white for the scan), never the original photo.

**Architecture:** Meta's Segment Anything (ViT-B, quantized ONNX from `Xenova/sam-vit-base`, pinned commit) runs in a Web Worker via `@huggingface/transformers`: the photo is embedded once, each tap runs the small decoder. Pure pixel functions turn the mask into the PNG and the white-backed JPEG. A `GarmentPicker` screen (tap / undo / keep / use whole photo / choose another) is shared by the scan page, the closet form and "I made this"; `uploadPhoto` and the scan page upload whatever the picker returns.

**Tech Stack:** Next.js 15 client components, Web Worker (`new Worker(new URL(..., import.meta.url), { type: 'module' })`), `@huggingface/transformers@4.3.2` (exact pin), TypeScript, Vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-11-30-worn-photo-garment-design.md`

## Global Constraints

- After "Keep this" the original photo is **never uploaded**. Scan and closet upload the garment-on-white JPEG (`imagePath`) and the transparent PNG (`cutoutPath`); "I made this" uploads only the PNG.
- `/api/analyze` contract unchanged; `imageHash` = SHA-256 of the uploaded JPEG bytes.
- Model: `Xenova/sam-vit-base`, `revision: 'e9ff25bcbb89d0be0758fcdf28e91193bb7eb6e9'`, quantized files only (`vision_encoder_quantized.onnx`, `prompt_encoder_mask_decoder_quantized.onnx`, about 106 MB). Device `webgpu`, else `wasm`. No COOP/COEP header changes.
- Download wait up to **90 s** ("Getting ready…"), not counted against processing; reading the photo (embedding) timeout **20 s**; each tap's mask aims for about 1 s.
- Preload: scan page, and closet / "I made this" forms when they open; after the imgly preload; skipped when `navigator.connection.saveData` or `effectiveType` is not `4g` (then the download starts when a photo is picked). Request `navigator.storage.persist()` once.
- Copy (exact): title "Keep just the garment?"; help "Wearing it in the photo? Tap the piece you want to keep."; buttons "Use the whole photo", "Keep this", "Undo", "Choose another photo"; loading "Getting ready…"; failure "We can't cut out a garment on this phone right now."; too small "Tap closer to the middle of the garment."; photo label "Your photo. Tap the garment to select it."
- A selection under 1% of the photo is refused. No third-party SAM variants (SlimSAM, MobileSAM).

## Review Focus

- The person taps, then taps "Use the whole photo" → today's flow, the taps discarded, nothing of the mask uploaded. Test in Task 4.
- A second photo is picked while the first is still being read → the first result is ignored, no mix-up of masks. Test in Task 3.
- The model download fails or the worker crashes during a tap → the failure screen, never a stuck spinner. Test in Task 3.
- A closet form submitted while the picker is still open or reading → Save is disabled until a choice is made. Test in Task 5.
- The same photo, same taps → same `imageHash` (free re-scan cache hit). Test in Task 2.

---

### Task 1: Dependency

**Files:** Modify `package.json`, `package-lock.json`.

- [ ] **Step 1:** `npm install @huggingface/transformers@4.3.2 --save-exact`.
- [ ] **Step 2:** `npx tsc --noEmit -p .` and `npm run build` → pass.
- [ ] **Step 3: Commit** `chore: add transformers.js for the garment picker`.

### Task 2: Mask → cut-out PNG and garment-on-white JPEG (pure)

**Files:**
- Create: `lib/image/garmentMask.ts`
- Test: `tests/image/garmentMask.test.ts`

**Interfaces:**
- Produces:
  - `type Mask = { alpha: Uint8ClampedArray; width: number; height: number }` (0 or 255 per pixel, photo size)
  - `const MIN_SELECTION_SHARE = 0.01`
  - `selectionShare(mask: Mask): number`
  - `cleanMask(mask: Mask): Mask` — fills holes under ~0.1% of the image, softens the edge by 1–2 px.
  - `composeGarment(rgba: Uint8ClampedArray, mask: Mask): { cutout: Uint8ClampedArray; onWhite: Uint8ClampedArray; box: Box }` (`Box` and `contentBox` from `lib/image/crop.ts`)
  - `cutGarment(jpeg: Blob, mask: Mask, io?: PixelIO): Promise<{ cutout: Blob; garmentJpeg: Blob; hash: string }>` — decode, compose, crop both to `box`, encode PNG and JPEG (`JPEG_QUALITY` from prepare.ts), SHA-256 of the JPEG bytes (same helper as `prepareImage`). `PixelIO` is injectable decode/encode/sha256, following `ImageIO` in prepare.ts.

- [ ] **Step 1: Failing tests:** `selectionShare` of a 10×10 square in 100×100 = 0.01; `cleanMask` fills a 2-px hole, gives edge pixels between 0 and 255, leaves far-away pixels 0; `composeGarment` keeps colour inside, white outside in `onWhite`, transparent outside in `cutout`, `box` hugs the mask; `cutGarment` with a fake io: same inputs twice → same hash, a different mask → a different hash, types `image/png` / `image/jpeg`.
- [ ] **Step 2: Run** `npx vitest run tests/image/garmentMask.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(image): cut a garment mask into a PNG and a white-backed JPEG`.

### Task 3: The model in a worker

**Files:**
- Create: `lib/image/samModel.ts`, `lib/image/sam.worker.ts`
- Test: `tests/image/samModel.test.ts`

**Interfaces:**
- Produces:
  - Constants: `SAM_MODEL = 'Xenova/sam-vit-base'`, `SAM_REVISION = 'e9ff25bcbb89d0be0758fcdf28e91193bb7eb6e9'`, `SAM_DOWNLOAD_TIMEOUT_MS = 90_000`, `SAM_EMBED_TIMEOUT_MS = 20_000`.
  - `type Point = { x: number; y: number }` (photo pixels)
  - `type SamBackend = { ready(): Promise<void>; embed(jpeg: Blob): Promise<number /* photo id */>; mask(photoId: number, points: Point[]): Promise<Mask> }`
  - `class GarmentSession` — `constructor(backend?: SamBackend, opts?: { downloadMs?: number; embedMs?: number })`; `open(jpeg: Blob, onWaiting?: () => void): Promise<'ready' | 'failed'>` (waits for `ready()` within `downloadMs`, calling `onWaiting` if not ready at once, then `embed()` within `embedMs`); `select(points: Point[]): Promise<Mask | null>` (null after failure, when a newer `open` has started, or when the backend throws); `close()`.
  - `preloadSam(backend?: SamBackend): Promise<void>` — never throws; does nothing when `saveData` or `effectiveType !== '4g'`; calls `navigator.storage.persist()` once (ignored if missing).
- Worker: `SamModel.from_pretrained` and `AutoProcessor.from_pretrained` with `{ revision, dtype: 'q8', device }` (WebGPU, fallback `'wasm'`); `embed` = processor + `model.get_image_embeddings`, keeping only the latest photo; `mask` = model with `input_points` / `input_labels` (all 1), `processor.post_process_masks`, the highest `iou_scores` mask, returned at photo size as a transferable buffer.

- [ ] **Step 1: Failing tests** (fake backend): ready at once → `'ready'`, no `onWaiting`; slow ready → `onWaiting` once; ready over `downloadMs` → `'failed'`; embed over `embedMs` → `'failed'`; embed throws → `'failed'`; `select` returns the backend's mask; `select` after a failure → null; `mask` throws → null; a second `open` while the first is embedding → the first `select` returns null and the second works; `preloadSam` skips on saveData and on `3g`, and swallows a rejected `ready()`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** (the default backend creates the worker lazily, once; a worker `error` event rejects pending calls).
- [ ] **Step 4: Run** → PASS; `npm run build` → PASS (the worker bundles).
- [ ] **Step 5: Commit** `feat(image): Segment Anything in a worker for tapping a garment`.

### Task 4: The garment picker screen

**Files:**
- Create: `components/GarmentPicker.tsx`, `components/garmentPicker.module.css`
- Test: `tests/components/GarmentPicker.test.tsx`

**Interfaces:**
- Consumes: Task 2 `cleanMask`, `selectionShare`, `MIN_SELECTION_SHARE`, `cutGarment`; Task 3 `GarmentSession`, `Point`.
- Produces:
  - `type PickResult = { kind: 'garment'; cutout: Blob; garmentJpeg: Blob; hash: string } | { kind: 'whole' } | { kind: 'cancel' }`
  - `GarmentPicker({ jpeg, previewUrl, session?, onDone }: { jpeg: Blob; previewUrl: string; session?: GarmentSession; onDone: (r: PickResult) => void })` — opens the session on mount; shows the photo (a labelled tap area with the exact label), the help, an outline overlay of the current mask (canvas), and the buttons; tap = add a point (converted from the displayed size to photo pixels) → `select`; "Undo" removes the last point; "Keep this" disabled until a mask exists; refuses a mask under 1% with the exact copy; on keep → `cutGarment(cleanMask(mask))` → `onDone({ kind: 'garment', … })`; "Use the whole photo" → `{ kind: 'whole' }`; "Choose another photo" → `{ kind: 'cancel' }`; while waiting for the download shows "Getting ready…"; on `'failed'` shows the failure copy with only "Use the whole photo" and "Choose another photo".

- [ ] **Step 1: Failing tests** with a fake session: renders title, help and buttons; "Keep this" disabled before a tap; a tap calls `select` with the scaled point and enables "Keep this"; two taps then "Undo" → `select` called with one point; a tiny mask → the "Tap closer…" line and "Keep this" stays disabled; "Keep this" → `onDone` with `kind: 'garment'` and the hash; "Use the whole photo" after taps → `{ kind: 'whole' }`; failed session → failure copy, no tap area, no "Keep this"; slow session → "Getting ready…".
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** using `ui.choice`, `ui.button` and the existing tokens; the overlay uses `--slate` at low opacity with a white edge line (`--signal` is reserved for the Concept badge).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(ui): garment picker: tap the piece to keep`.

### Task 5: Use the picker on every upload path

**Files:**
- Modify: `app/scan/page.tsx`, `lib/ui/closetClient.ts`, `app/closet/page.tsx`, `components/MadeThis.tsx`
- Test: the scan page test (`tests/ui/ScanCapture.test.tsx` or a new `tests/ui/scanPicker.test.tsx`), `tests/ui/closetClient.test.ts` (create), `tests/components/MadeThis.test.tsx` (create or extend), `tests/ui/closetForm.test.tsx` (create)

**Interfaces:**
- Consumes: Task 4 `GarmentPicker`, `PickResult`; Task 3 `preloadSam`.
- Produces: `uploadPhoto(file: File, pick: Exclude<PickResult, { kind: 'cancel' }>, onStep?, opts?: { cutoutOnly?: boolean }): Promise<UploadedPhoto>` — `garment`: uploads `<id>.jpg` = `garmentJpeg` and `<id>-cutout.png` = `cutout` (only the PNG with `cutoutOnly`), never the original; `whole`: today's behaviour. `UploadedPhoto` unchanged (`imagePath`, `cutoutPath`, `paths`; with `cutoutOnly`, `imagePath` = `cutoutPath`).
- Scan page: after `prepareImage`, render `GarmentPicker`; `garment` → upload the two files and `analyze({ imagePath, cutoutPath, imageHash: pick.hash })`; `whole` → today's flow (imgly); `cancel` → back to choosing a photo, nothing uploaded. Call `preloadSam()` after `preloadBackgroundRemoval()`.
- Closet form and MadeThis: open `GarmentPicker` when a file is picked; keep the `PickResult` in state; "Save" disabled until there is a result; `cancel` clears the file input. Call `preloadSam()` when the form opens. MadeThis uses `cutoutOnly`.

- [ ] **Step 1: Failing tests:** scan — "Keep this" uploads exactly two objects (garment JPEG, PNG) and analyzes with `pick.hash`; "Use the whole photo" uploads the original and the imgly cut-out as today; "Choose another photo" uploads nothing. closetClient — `garment` paths contain no original; `cutoutOnly` uploads one PNG. Closet form — Save disabled while the picker is open; after "Keep this" Save posts the garment paths. MadeThis — a kept garment uploads only the PNG.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit -p .`, `npm run build` → all pass.
- [ ] **Step 5: Commit** `feat: worn photos keep only the tapped garment on scan, closet and I made this`.

### Task 6: The scan reads the outer layer

**Files:** Modify `lib/ai/prompts.ts` (`VISION_PROMPT`); Test `tests/ai/visionFibre.test.ts`.

- [ ] **Step 1: Failing test:** `VISION_PROMPT` contains "When garments are layered, describe only the outermost, most visible garment".
- [ ] **Step 2: Run** → FAIL. **Step 3:** add the rule. **Step 4:** `npx vitest run tests/ai` → PASS.
- [ ] **Step 5: Commit** `feat(vision): layered garments read as the outer piece`.

### Task 7: Check on a phone-sized browser

- [ ] **Step 1:** Dev server (`npm run dev -- -p 3001`) in this worktree, signed in. With worn photos supplied by the owner (top and trousers; a jacket over a tee) and a flat-lay fixture: tap the top, the trousers, the jacket; check no face or skin in the cut-out; undo; whole photo; choose another.
- [ ] **Step 2:** Mobile emulation with 4× CPU throttle and "Fast 4G": record the first download time, the photo-reading time and a tap's time in `docs/models.md`; a second visit loads from cache.
- [ ] **Step 3:** One real scan of a kept garment (one AI call, about $0.01): the result page shows the garment alone.
- [ ] **Step 4:** Add a "Worn photos" note to `docs/DEMO-DAY.md` (first use downloads about 106 MB; no migration). **Commit** `docs: worn photo picker timings and demo notes`.
