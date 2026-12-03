# Completing cut-off garments for the closet and WOS

Date: 2026-12-03. Size: a small change (short design).

## Intent

Some closet cut-outs are incomplete. Trousers photographed on a person come out with the waist cut off at the photo's edge, and a jacket partly hidden by arms came out as a scrap. They look broken in the closet room and on the WOS figure. The owner wants an AI image model to complete the garment, using the visible cloth as the reference.

## Goals

- In the **closet** and on the **WOS figure**, an incomplete piece shows a completed version of the same garment.
- Pieces that look cut off are completed automatically when added to the closet.
- Any piece can be completed by hand with a "Complete this piece" button in the closet's zoomed view. This also covers pieces already in the closet.

## Non-goals

- The result page and scan reading do not change: the AI scan, history and recipes still use the real photo and cut-out.
- Concepts (redesigns) are a separate feature.
- No bulk redraw of existing pieces.

## Anti-goals

- A good photo is never silently replaced by a drawing.
- The completed picture must not pass as a photo: the zoomed view says "Completed by AI from your photo".
- Completion must not change what the garment is: same colour, fabric, print and details, with no added logos or text.

## Approaches considered

- **A. Redraw the whole piece (picked by the owner).** Place the cut-out on a white square. The OpenAI image editor redraws the exact garment, complete, laid flat and front-facing. SAM 3 cuts the result out. This mirrors `lib/ai/shoeFront.ts`, and one prompt covers both edge cuts and gaps in the middle. The cost is that the image is fully AI-drawn, so fine print or logos can drift.
- **B. Fill only the missing area with a mask.** This keeps the real pixels, but the app would have to guess where the missing part is and how big it is. It is poor for gaps in the middle, and the join often shows.
- **C. A fal.ai fill model.** The same guessing problem as B, plus a new model to tune and pay for.

## Design

- **New module `lib/ai/garmentComplete.ts`**, shaped like `shoeFront.ts`. A pure function takes the cut-out and `{ draw, cut }` and returns a PNG or null. Its prompt asks for this exact garment, complete, flat-lay, front-facing, keeping the same colours, fabric, texture, print and details, on a plain white background, with no people, hands, hangers or text. SAM 3 cuts it out using the garment's name or type. Any failure returns null, and the piece keeps its real cut-out.
- **Storage:** a new nullable column `garments.complete_path` in a new migration (`0020_…`), next to `front_path`. It is kept separate from `front_path` so that shoes keep their own front-view logic. Deleting a piece also deletes the completed image, the same as `front_path`.
- **Showing it:**
  - The closet room and the Reworked originals rail use the completed URL when present, otherwise the cut-out.
  - The WOS figure uses the completed URL for every slot except shoes, which keep `frontUrl`.
  - The zoomed view shows "Completed by AI from your photo" and has a "Show my photo" toggle.
- **Automatic trigger (revised 2026-12-03; the owner picked "complete pieces photographed on a person"):** the app does not store whether a photo had a person in it, so the scan's vision AI answers directly. `VISION_PROMPT` gains a boolean `incomplete`: true when part of the garment is missing from view, because it is cut off by the photo's edge, hidden behind arms, hands or another garment, or chopped. This costs nothing extra (the scan runs anyway), and it catches covered pieces as well as edge cuts. Scans made before this change have no `incomplete` value and count as false. When a scanned piece is saved to the closet (`save_scan`) and its scan says `incomplete: true`, completion runs inside the same paid add (like `shoeFrontPath`). It is skipped for shoes and accessories. Quick add and accessory adds have no scan, so they rely on the button.
- **Manual trigger:** the zoomed view shows "Complete this piece" when the piece is clothing and has no completed image. It calls a new action on the closet API (for example `POST /api/closet` with `action: 'complete'`) for the owner's own piece only, then refreshes. Once a completed image exists, the zoomed view also offers "Redo".
- **Cost:** two paid calls (one image edit and one SAM 3 cut) per completion.

## Left to the builder

- Prompt wording, tuned against the black trousers, brown trousers, jeans and orange jacket now in the owner's closet.
- Copy and placement of the button and the label, within the existing design system.
