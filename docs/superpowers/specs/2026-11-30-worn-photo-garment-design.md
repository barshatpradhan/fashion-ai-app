# Worn photos: keep the garment, remove the person — design

Status: approved by the owner on 2026-11-30 (approach A; layering answered; more loading time asked for).
Extends: `docs/superpowers/specs/2026-11-19-ai-circular-fashion-app-design.md`. Touches the scan upload
(`app/scan/page.tsx`) and the closet upload (`lib/ui/closetClient.ts` `uploadPhoto`).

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
- **Detect a worn photo** on the phone, before anything is uploaded.
- **Keep only the garment's pixels** (no face, skin, hair or other clothes) as the cut-out.
- **The AI reads only that garment**: the image sent for the scan is the garment alone on a plain white background.
- **Choose the piece** when the photo shows several garments: "Which piece?" with one choice per garment found
  (for example "Top" and "Trousers").
- **Private by default**: for a worn photo the original photo (with the face) is never uploaded; only the
  garment image and its cut-out are.
- Works for every entry point that uploads a photo: Scan, adding a piece to the closet, and the "I made this"
  remake photo (`components/MadeThis.tsx`, via `uploadPhoto`), each with the chooser and the fallback prompt.
- The closet's later re-cut of a piece saved as a plain photo (`cutOutSavedPhoto`) also runs the clothing model, so a
  person is never kept in a cut-out made later *(my call, from review; this is the existing on-view re-cut, not a
  batch re-processing)*.

### Non-goals
- No server-side or paid AI image editing; nothing generative (the garment is never redrawn).
- No change for photos without a person: they keep today's background removal.
- No re-processing of scans or closet pieces already saved.
- No shoes (the app has no shoe garment type).

### Anti-goals (a failure even if it works)
- A face or skin left visible in a saved garment or sent to the AI for a worn photo.
- A scan that fails or blocks because the clothing model did not load (it must fall back).
- A noticeably slower scan for ordinary flat-lay or hanger photos.

## 3. Constraints

- Runs in the browser, like the existing cut-out: dynamic import, loaded only on the scan and closet screens.
- Model: `segformer_b2_clothes` (ONNX conversion `Xenova/segformer_b2_clothes`, used via `@huggingface/transformers`,
  a new dependency). Its labels: background, hat, hair, sunglasses, upper-clothes, skirt, pants, dress, belt,
  left/right shoe, face, left/right leg, left/right arm, bag, scarf.
- **Licence gate:** the model is listed as MIT and was trained on a human-parsing dataset. The builder must open the
  model's licence text and the dataset's terms and confirm commercial use is allowed before this ships. If it is not,
  stop and report; do not ship.
- The server is unchanged in contract: `/api/analyze` still receives `{ imagePath, cutoutPath, imageHash }`, downloads
  `imagePath` and hashes its bytes. Here `imagePath` points at the garment-on-white JPEG.
- Existing timeouts and fallbacks stay (`BG_REMOVAL_TIMEOUT_MS`, original photo when removal fails).

## 4. Approaches (decided)

| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | Clothing segmentation model in the browser; keep the chosen garment's pixels; the AI reads that garment | Faithful to the real garment, removes the person, free and private. Costs a one-off model download and a couple of seconds on phones | **Chosen** |
| B | AI image edit on the server ("this garment alone") | Clean product look, but the garment is redrawn (invented hidden parts), ~$0.05 and ~8 s per upload | Rejected |
| C | Scan AI draws a box around the garment, crop to it | Cheap, but arms, neck and other clothes stay inside the box | Rejected |

The owner chose A ("go with A").

## 5. Design

### 5.1 The flow (scan and closet upload)

```
photo → prepareImage → clothing model (on the phone)
  ├─ no person found ......................... today's flow (imgly cut-out, original uploaded)
  ├─ person + one garment ..................... cut that garment
  ├─ person + several garments ................ "Which piece?"  [Top] [Trousers] [Bag] → cut the chosen one
  ├─ person + no garment big enough ........... message: "We couldn't find a garment to keep. Try a photo with
  │                                              the piece more in view."  (nothing uploaded)
  └─ model failed / timed out ................. today's flow (see 5.5)
cut garment → upload garment-on-white JPEG (imagePath) + transparent PNG cut-out (cutoutPath) → /api/analyze
```

### 5.2 Worn-photo detection

A photo counts as worn when the person labels (face, hair, arms, legs) together cover at least a small share of the
image. The exact threshold is the builder's, tuned on the test photos in `tests/fixtures/ai` plus a few worn photos.

### 5.3 Garments offered

Garment groups and their chip names: upper-clothes "Top", dress "Dress", skirt "Skirt", pants "Trousers",
hat "Hat", scarf "Scarf", bag "Bag", belt "Belt". Shoes and sunglasses are never offered.

Which chips appear depends on where the photo was added *(my call, from review)*:
- **Scan:** every group found.
- **Closet, adding clothing:** Top, Dress, Skirt, Trousers only.
- **Closet, adding an accessory:** Hat, Scarf, Bag, Belt only.
- **"I made this" remake photo:** clothing groups (remakes are garments).
If no group of the allowed kind is big enough, the "couldn't find a garment" message shows.

**Layered tops** (owner's answer): the model has one "upper-clothes" label, so a jacket over a tee is one region.
Use the layer that shows most and ignore the inner one:
- The scan prompt gains one rule: when garments are layered, describe only the outermost, most visible garment
  (its type, fabric, fibre and colours), not what shows underneath.
- The cut-out cannot remove the visible strip of an inner layer (a known limit of this model). The hint under the
  chips says: "Wearing layers? We'll read the outer piece." A group is offered only
if it covers enough of the image to be worth keeping (builder's threshold). Chips are ordered by size, largest first.
With exactly one group the choice is skipped.

### 5.4 The cut

- **Cut-out (PNG):** the chosen group's pixels kept, everything else transparent; small holes filled and the edge
  softened by a pixel or two so it does not look jagged; then `cropToContent` as today.
- **What the AI reads (JPEG):** the same pixels on a plain white background, cropped the same way. Its hash
  (SHA-256 of these bytes) is the `imageHash`, so re-uploading the same worn photo and choosing the same piece is a
  free cache hit, as today.
- The original photo is not uploaded for a worn photo.

### 5.5 Fallbacks

- Model fails to load or takes longer than the existing removal timeout: fall back to today's flow. Because the
  original would then be uploaded with the person in it, the user is told first: "We couldn't separate the garment
  from you in this photo. Upload it as it is?" with "Upload anyway" and "Choose another photo".
- The cut loses too much (reuse `cutoutLooksBroken`): same fallback.

### 5.6 Loading and speed *(my calls, from review)*

- **Download is separate from processing.** The clothing model is preloaded on the scan page and on the closet and
  "I made this" screens. If a photo arrives before it has finished downloading, the step reads "Getting ready…" and
  waits for the download (up to 90 s, owner: "let the phone a little more time") without counting it against the
  processing timeout. The clothing model gets its own processing timeout of 20 s (today's cut-out has 12 s). Only a
  failed download, a download over 90 s, or processing over 20 s counts as a failure (5.5). So a first visit or a slow
  connection does not trigger the "Upload anyway?" prompt on a flat-lay.
- **Speed budget:** at most about 2 s added on a mid-range phone for a photo without a person. The model runs off
  the main thread (a worker, WebGPU where available, wasm otherwise; inference on the main thread once froze the page
  for 36.9 s) on a copy downscaled to about 512 px; the mask is scaled back up for the cut. Photos without a person
  keep today's imgly cut-out.


The model is fetched on demand and preloaded where the imgly model is preloaded today, so the wait is not inside the
scan. Every photo runs the clothing model first, because it is what tells whether a person is in the photo. When it
cannot run (5.5), the app cannot tell, so it always asks before uploading the original: privacy over one extra tap
in that rare case. *(My call.)*

## 6. Left to the builder

- Thresholds (person share, minimum garment share), the edge softening, and the model variant (b2 quantized
  preferred; b0 only if b2 is too slow on a mid-range phone).
- Exact copy and the look of the "Which piece?" chips, using the existing `ui.choice` chips.
- Where the shared logic lives (a `lib/image/garmentMask.ts` beside `prepare.ts` and `crop.ts` fits the codebase).
- Tests, test-first: label-map → groups offered; mask → PNG/JPEG cut; worn vs not worn; one vs several garments;
  fallbacks (model error, timeout, broken cut); the scan page and closet upload never upload the original for a worn
  photo; the "Which piece?" choice.

## 7. Out of scope (later)

- Splitting one worn photo into several closet pieces at once.
- Re-processing existing scans or closet pieces.
- Shoes.
