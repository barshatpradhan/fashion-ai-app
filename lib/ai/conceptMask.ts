/**
 * Masked Concept editing (owner, 2026-12-01: "don't completely change the garments, do some little redesigns"). The
 * garment's cut-out is placed on a white square; the part a recipe changes is masked (SAM 3 finds named parts such as
 * sleeves or a collar; 'hem', 'lower' and 'upper' are bands of the garment's outline); the image model edits that
 * part; then everything outside the mask is put back from the original, pixel for pixel, because image models treat a
 * mask as a hint and redraw the rest a little. The pixel work here is pure so it can be tested.
 */
import type { EditArea } from '@/lib/domain/vocabulary';

/** The image model's square, in pixels. */
export const CANVAS = 1024;
/** Share of the canvas the garment fills, leaving room for a longer or wider part. */
export const FILL = 0.84;

export type Box = { x: number; y: number; w: number; h: number };

/** The garment on white: the box of pixels that are clearly not white. */
export function garmentBox(rgba: Uint8Array, w: number, h: number): Box | null {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (rgba[i] > 235 && rgba[i + 1] > 235 && rgba[i + 2] > 235) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** A band of the garment's outline (1 = may change): the hem, the lower half, or the top part. */
export function bandMask(box: Box, area: Extract<EditArea, 'hem' | 'lower' | 'upper'>, w: number, h: number): Uint8Array {
  const m = new Uint8Array(w * h);
  const padX = Math.round(box.w * 0.06);
  const [from, to] =
    area === 'hem' ? [box.y + box.h * 0.82, box.y + box.h * 1.08]
    : area === 'lower' ? [box.y + box.h * 0.5, box.y + box.h * 1.04]
    : [box.y - box.h * 0.04, box.y + box.h * 0.4];
  const y0 = Math.max(0, Math.floor(from)), y1 = Math.min(h, Math.ceil(to));
  const x0 = Math.max(0, box.x - padX), x1 = Math.min(w, box.x + box.w + padX);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 1;
  return m;
}

/** Grow the area by r pixels (a square neighbourhood), so the old outline of a changed part is inside it. */
export function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  // Separable: rows, then columns.
  const rows = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -Infinity;
    for (let x = 0; x < w; x++) if (m[y * w + x]) last = x; else if (x - last <= r) rows[y * w + x] = 1;
    last = Infinity;
    for (let x = w - 1; x >= 0; x--) if (m[y * w + x]) { last = x; rows[y * w + x] = 1; } else if (last - x <= r) rows[y * w + x] = 1;
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -Infinity;
    for (let y = 0; y < h; y++) if (rows[y * w + x]) { last = y; out[y * w + x] = 1; } else if (y - last <= r) out[y * w + x] = 1;
    last = Infinity;
    for (let y = h - 1; y >= 0; y--) if (rows[y * w + x]) last = y; else if (last - y <= r) out[y * w + x] = 1;
  }
  return out;
}

/** A soft 0-255 edge: a box blur of radius r over the 0/1 area, so the edit blends into the original at the seam. */
export function feather(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += m[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / n;
      s += m[y * w + Math.min(w - 1, x + r + 1)] - m[y * w + Math.max(0, x - r)];
    }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = Math.round((s / n) * 255);
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** The OpenAI edit mask: transparent where the model may change the image, opaque everywhere else. */
export function openAiMaskRgba(area: Uint8Array): Uint8Array {
  const out = new Uint8Array(area.length * 4).fill(255);
  for (let i = 0; i < area.length; i++) if (area[i]) out[i * 4 + 3] = 0;
  return out;
}

/** The edit inside the soft area, the original everywhere else (exactly where soft is 0). Opaque RGBA. */
export function compositeEdit(original: Uint8Array, edited: Uint8Array, soft: Uint8Array): Uint8Array {
  const out = new Uint8Array(original.length);
  for (let i = 0; i < soft.length; i++) {
    const a = soft[i] / 255;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(edited[i * 4 + c] * a + original[i * 4 + c] * (1 - a));
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** What SAM 3 is asked to find: the part of this garment ("sleeves of the denim jacket"). */
export function partPrompt(area: EditArea, garment: string): string {
  return `${area} of the ${garment.trim().toLowerCase() || 'garment'}`;
}

/** Areas found by name in the photo; the rest are bands of the outline (or the whole garment). */
export const PART_AREAS: ReadonlySet<EditArea> = new Set<EditArea>([
  'sleeves', 'cuffs', 'collar', 'neckline', 'hood', 'pockets', 'buttons', 'waistband', 'knees', 'elbows',
]);

/** Near-white, in every channel: the image model's background in an edited area. */
const NEAR_WHITE = 228;

/**
 * Inside the edit area, near-white becomes the canvas white (seen live 2026-12-01: the model's "white" was a light
 * grey that left a ghost of the removed long sleeves). Outside the edit nothing changes: that is the original photo.
 */
export function whitenEditedBackground(rgba: Uint8Array, soft: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba);
  for (let i = 0; i < soft.length; i++) {
    if (!soft[i]) continue;
    const p = i * 4;
    if (out[p] >= NEAR_WHITE && out[p + 1] >= NEAR_WHITE && out[p + 2] >= NEAR_WHITE) out.set([255, 255, 255], p);
  }
  return out;
}
