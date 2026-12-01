# Worn photos: keep the garment, remove the person — design

Status: approved by the owner on 2026-12-01 (approach A2, tap the garment; licence reading accepted; faster loading on phones asked for).
Extends: `docs/superpowers/specs/2026-11-19-ai-circular-fashion-app-design.md`. Touches the scan upload
(`app/scan/page.tsx`), the closet upload (`lib/ui/closetClient.ts` `uploadPhoto`) and "I made this"
(`components/MadeThis.tsx`).

## 1. Intent and why

People often photograph a garment while wearing it. Today the browser cut-out (`@imgly/background-removal`) removes
the background but keeps the whole foreground, so a worn photo keeps the person: face, arms, legs and the other
clothes. The owner named the two places this hurts:

- **The closet.** The saved piece shows a person, not a garment, in the closet room and in Concepts.
- **The AI scan.** The scan reads the whole photo, so with a shirt and jeans on a person it may describe the wrong
  piece, and the person is sent to the AI provider.

Goal: when a photo shows a person wearing clothes, keep only the chosen garment, both for what is saved and for what
the AI reads.

## 2. Goals, non-goals, anti-goals

### Goals
- **Tap to keep the garment.** After choosing a photo, the person can tap the piece they want; the app cuts out
  exactly that piece (no face, skin, hair or other clothes) as the saved cut-out.
- **The AI reads only that garment**: the image sent for the scan is the tapped garment alone on a plain white
  background.
- **Layers work by tapping**: tap the jacket and only the jacket is kept; tap the tee and only the tee.
- **Private by choice**: after the person taps a garment and keeps it, the original photo (with the face) is never
  uploaded; only the garment image and its cut-out are.
- **Quick to skip**: a photo of a garment on its own keeps today's flow with one "Use the whole photo" tap.
- Works for every entry point that uploads a photo: Scan, adding a piece to the closet, and the "I made this" remake
  photo.

### Non-goals
- No server-side or paid AI image editing; nothing generative (the garment is never redrawn).
- No automatic person detection (the licensed option for that was research-only; the person decides by tapping).
- No re-processing of scans or closet pieces already saved; the closet's later re-cut (`cutOutSavedPhoto`) stays as
  it is.

### Anti-goals (a failure even if it works)
- A face or skin left in the cut-out after the person tapped a garment, or the original uploaded after "Keep this".
- A scan that fails or blocks because the model did not load (it must offer the whole photo or another photo).
- Making photos of a garment on its own noticeably slower or harder than today (one extra tap at most).

## 3. Constraints

- Runs in the browser, in a Web Worker (inference on the main thread once froze the page for 36.9 s), loaded only on
  the scan, closet and "I made this" screens.
- **Model and licence:** Meta's Segment Anything, ViT-B (`facebook/sam-vit-base`; ONNX for the browser:
  `Xenova/sam-vit-base`, quantized), via `@huggingface/transformers` (new dependency, exact pin `4.3.2`). Meta's
  README: "The model is licensed under the Apache 2.0 license." Its training data (SA-1B) is "Research purposes only";
  those terms govern the dataset, while Meta released the model itself under Apache 2.0. Recorded in
  `docs/models.md`. If the owner or a later legal reading says otherwise, the feature is removed. Third-party
  re-trained variants (SlimSAM, MobileSAM) are **not** used: their weights were trained by others on the
  research-only dataset.
- The first choice, `segformer_b2_clothes`, failed the licence check (NVIDIA SegFormer licence: research or
  evaluation only) and is not used.
- The server is unchanged in contract: `/api/analyze` still receives `{ imagePath, cutoutPath, imageHash }`, downloads
  `imagePath` and hashes its bytes. After "Keep this", `imagePath` points at the garment-on-white JPEG.
- Download wait up to **90 s** ("Getting ready…"), not counted against processing; processing timeout **45 s** for
  reading the photo (owner: "let the phone a little more time"). Today's imgly timeout stays 12 s.

## 4. Approaches (decided)

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A1 | Clothing-label model (`segformer_b2_clothes`) finds garments automatically | Automatic, but research-only licence; cannot separate layers | Chosen first, **dropped at the licence check** |
| **A2** | Tap the garment; Segment Anything (Meta, Apache 2.0) cuts what was tapped | Licensed for commercial use, separates layers, works for any garment or accessory. Costs one tap and a larger one-off download | **Chosen** (owner, after the licence check) |
| B | AI image edit on the server ("this garment alone") | Redraws the garment, ~$0.05 and ~8 s per upload | Rejected |
| C | Scan AI draws a box, crop to it | Arms, neck and other clothes stay inside the box | Rejected |
| D | Clothes-vs-person model (MediaPipe) | Removes skin, but all clothes are one region: no choosing a piece | Rejected |

## 5. Design

### 5.1 The flow (scan, closet upload, "I made this")

```
photo → prepareImage → "Keep just the garment?" screen (the photo, large)
  │   The model starts reading the photo in the background as soon as the screen opens.
  ├─ "Use the whole photo" ....................... today's flow (imgly cut-out, original uploaded)
  ├─ tap the garment ............................. outline of what will be kept
  │     ├─ tap a missed part ..................... added to the selection
  │     ├─ "Undo" ................................ last tap removed
  │     └─ "Keep this" ........................... cut → upload garment JPEG + PNG → /api/analyze
  ├─ "Choose another photo" ...................... back, nothing uploaded
  └─ model failed / timed out .................... "We can't cut out a garment on this phone right now." with
                                                     "Use the whole photo" and "Choose another photo"
```

**Closet and "I made this"** *(my call, from review)*: the tap screen opens as soon as the photo is picked in the
form, before "Save"; the chosen result (cut garment or "whole photo") is kept in the form and uploaded on "Save".
"I made this" uploads only the transparent cut-out after "Keep this" (that path keeps only the cut-out today).

Copy (exact): title "Keep just the garment?"; help "Wearing it in the photo? Tap the piece you want to keep.";
buttons "Use the whole photo", "Keep this", "Undo", "Choose another photo"; while loading the model "Getting ready…";
a too-small selection "Tap closer to the middle of the garment."

### 5.2 Tapping

- Each tap is a "keep" point for the model; the outline shows the current mask over the photo (a soft tint plus an
  edge line, from the existing tokens). "Keep this" is enabled once there is a selection.
- The model's highest-scoring mask for the points is used. "Remove this part" taps are out of scope.
- Accessible: the buttons are real buttons; the photo has the label "Your photo. Tap the garment to select it."

**Choosing the piece** *(my call, after the browser check)*: one tap gives the model's candidates (usually a part, the
garment, and the whole figure); the most confident one was the whole figure when tapping a jacket. The picker keeps
all candidates, smallest first, starts on the middle one, and offers "Smaller" and "Bigger".

### 5.3 The cut

- **Cut-out (PNG):** the mask's pixels kept, everything else transparent; small holes filled and the edge softened
  by a pixel or two; then cropped to content as today.
- **What the AI reads (JPEG):** the same pixels on a plain white background, cropped the same way. Its SHA-256 is the
  `imageHash`.
- A selection under about 1% of the photo is refused with the "Tap closer…" line.
- After "Keep this" the original photo is not uploaded.

### 5.4 The scan reads the outer layer

The scan prompt gains one rule: when garments are layered, describe only the outermost, most visible garment (its
type, fabric, fibre and colours). With tapping this mostly matters for "Use the whole photo".

### 5.5 Loading and speed *(my calls, from review)*

- **Where from:** the model files load from Hugging Face (`Xenova/sam-vit-base`, quantized), pinned to one commit
  (`revision`), the same way today's cut-out loads its model from its provider's CDN. Only model files are fetched;
  photos never leave the phone. The download size is recorded in `docs/models.md`.
- **Weights per device** *(changed after the 2026-12-01 browser check; owner chose "option 1")*: on the graphics chip
  (WebGPU) the fp16 files (`vision_encoder_fp16.onnx` 180 MB + `prompt_encoder_mask_decoder_fp16.onnx` 9 MB, about
  190 MB once); on the processor (wasm) the quantized files (about 106 MB). The quantized files on WebGPU took over
  90 s to read one photo. Pinned to commit `e9ff25bcbb89d0be0758fcdf28e91193bb7eb6e9`.
- **Measured** (desktop Chrome, Intel integrated GPU, 8 cores): the first run after loading compiles shaders (~47 s),
  so "ready" includes a warm-up run on a blank image, inside the 90 s getting-ready budget; after that a photo reads in
  about 11-21 s. Owner, 2026-12-01: allow a longer wait — the reading limit is **45 s**, and the screen says
  "Reading your photo – this can take up to a minute on a phone." while "Use the whole photo" stays available.
- **Early, in the background:** the scan page, and the closet and "I made this" forms when they open, start the
  download while the person is still choosing a photo, queued after today's imgly preload so the two do not compete.
  Skipped when the browser asks to save data or the connection is slower than 4G; then the download starts when the
  photo is picked (the 90 s "Getting ready…" wait covers it).
- **Kept on the phone:** the files stay in the browser's cache after the first time (transformers.js caches them),
  and the app asks for persistent storage (`navigator.storage.persist()`) so the browser does not clear them.
- **The photo is read the moment it is picked**, while the tap screen opens, so taps are ready sooner.
- **No cross-origin isolation:** the site's headers are not changed (COOP/COEP could break image loading). The model
  uses WebGPU where the phone has it and single-thread wasm otherwise; a phone too slow to read the photo within
  45 s gets the "We can't cut out a garment…" screen, which still offers "Use the whole photo".
- The photo is read once (the slow part, in the worker); each tap is then fast.
- Budget on a mid-range phone, once the model is downloaded: reading the photo within the 45 s timeout; each tap's
  outline within about 1 s.

## 6. Left to the builder

- Hole-fill and edge-softening details; the outline's look within the existing tokens.
- Where code lives (`lib/image/garmentMask.ts` for pixel work, `lib/image/samModel.ts` plus a worker).
- Tests, test-first: points → mask request; mask → PNG/JPEG cut and hash; the tap screen (tap, undo, keep, use
  whole photo, choose another, model failure, too-small selection); every upload path never uploads the original
  after "Keep this".
- Measure and record the model's download size in `docs/models.md`.

## 7. Out of scope (later)

- Splitting one worn photo into several closet pieces at once.
- Re-processing existing scans or closet pieces.
- "Remove this part" taps; automatic person detection.
