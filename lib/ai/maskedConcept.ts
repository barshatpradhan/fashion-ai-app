import 'server-only';
/**
 * The Concept as a small redesign (owner, 2026-12-01): only the part a recipe changes is redrawn. The garment's cut-out
 * is centred on a white square, the part is masked (SAM 3 for named parts, a band of the outline for hem / lower /
 * upper), the image model edits inside the mask, and everything outside it is put back from the original, so the rest
 * of the garment is the user's own photo, pixel for pixel. Null when the recipe remakes the whole garment or the part
 * cannot be found: the caller then draws the Concept the usual way.
 */
import sharp from 'sharp';
import { EDIT_AREAS, type EditArea } from '@/lib/domain/vocabulary';
import type { KbEntry } from '@/lib/domain/types';
import type { VisionResult } from '@/lib/ai/visionSchema';
import {
  CANVAS, FILL, PART_AREAS, bandMask, compositeEdit, dilate, feather, garmentBox, openAiMaskRgba, partPrompt, whitenEditedBackground,
} from '@/lib/ai/conceptMask';

/** The model may change this much beyond the part, so the part's old outline is inside the edit. */
const GROW_EDIT = 18;
/** How far the edit is blended back into the original at the seam. */
const GROW_KEEP = 14;
const SEAM = 5;

export type MaskedDeps = {
  /** SAM 3: the named part as a CANVAS x CANVAS 0/1 mask, or null when it is not found. */
  findPart: (squarePng: Uint8Array, prompt: string) => Promise<Uint8Array | null>;
  /** The image model: edit the square where the mask is transparent; returns an image of the same square. */
  edit: (squarePng: Uint8Array, maskPng: Uint8Array) => Promise<Uint8Array>;
};

const isArea = (a: string | undefined): a is EditArea => !!a && (EDIT_AREAS as readonly string[]).includes(a);

export async function maskedConcept(
  cutout: Uint8Array, v: VisionResult, recipe: KbEntry, deps: MaskedDeps,
): Promise<Uint8Array | null> {
  const area = recipe.editArea;
  if (!isArea(area) || area === 'whole') return null;

  // The cut-out on a white square, with room around it for a longer or wider part.
  const fit = Math.round(CANVAS * FILL);
  const garment = await sharp(Buffer.from(cutout)).resize(fit, fit, { fit: 'inside' }).png().toBuffer();
  const squarePng = await sharp({ create: { width: CANVAS, height: CANVAS, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([{ input: garment, gravity: 'center' }]).flatten({ background: '#ffffff' }).png().toBuffer();
  const original = new Uint8Array(await sharp(squarePng).ensureAlpha().raw().toBuffer());

  let part: Uint8Array | null;
  if (PART_AREAS.has(area)) {
    part = await deps.findPart(new Uint8Array(squarePng), partPrompt(area, v.garment_type || 'garment'));
  } else {
    const box = garmentBox(original, CANVAS, CANVAS);
    part = box ? bandMask(box, area as 'hem' | 'lower' | 'upper', CANVAS, CANVAS) : null;
  }
  if (!part || !part.some((x) => x)) return null;

  const editArea = dilate(part, CANVAS, CANVAS, GROW_EDIT);
  const maskPng = await sharp(Buffer.from(openAiMaskRgba(editArea)), { raw: { width: CANVAS, height: CANVAS, channels: 4 } }).png().toBuffer();
  const edited = await deps.edit(new Uint8Array(squarePng), new Uint8Array(maskPng));
  const editedRaw = new Uint8Array(await sharp(Buffer.from(edited)).resize(CANVAS, CANVAS, { fit: 'fill' }).ensureAlpha().raw().toBuffer());

  // Outside the (slightly grown, feathered) part the result is the original exactly.
  const soft = feather(dilate(part, CANVAS, CANVAS, GROW_KEEP), CANVAS, CANVAS, SEAM);
  const out = whitenEditedBackground(compositeEdit(original, editedRaw, soft), soft);
  return new Uint8Array(await sharp(Buffer.from(out), { raw: { width: CANVAS, height: CANVAS, channels: 4 } }).png().toBuffer());
}
