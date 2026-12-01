import { describe, it, expect, vi } from 'vitest';
import sharp from 'sharp';
import { maskedConcept } from '@/lib/ai/maskedConcept';
import { CANVAS } from '@/lib/ai/conceptMask';
import type { KbEntry } from '@/lib/domain/types';
import type { VisionResult } from '@/lib/ai/visionSchema';

// Owner, 2026-12-01: masked Concept editing. The model edits only the recipe's part; the rest is the original garment.
const v = { garment_type: 'jacket', colors: [], fabric_guess: { value: 'denim', confidence: 0.9, alternatives: [] }, parts: {}, pattern: '',
  tags: [], named_styles: [] } as unknown as VisionResult;
const recipe = (editArea: string): KbEntry => ({ id: 'r', kind: 'redesign', title: 'r', body: '', tags: [], status: 'reviewed', editArea,
  garmentTypes: ['jacket'], result: 'The same jacket with shorter sleeves.' });

/** A navy garment block on transparent, as a cut-out PNG. */
const cutout = () => {
  const w = 200, h = 240, raw = Buffer.alloc(w * h * 4);
  for (let y = 20; y < 220; y++) for (let x = 30; x < 170; x++) raw.set([20, 30, 80, 255], (y * w + x) * 4);
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
};
/** The image model: returns the square it was given, painted solid red (so any pixel it touched shows). */
const redEdit = vi.fn(async (square: Uint8Array) => {
  const meta = await sharp(Buffer.from(square)).metadata();
  return new Uint8Array(await sharp({ create: { width: meta.width!, height: meta.height!, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer());
});
const px = async (png: Uint8Array, x: number, y: number) => {
  const { data, info } = await sharp(Buffer.from(png)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
};

describe('maskedConcept', () => {
  it('a band area (hem): the model changes the bottom of the garment, the top stays the original exactly', async () => {
    const out = await maskedConcept(new Uint8Array(await cutout()), v, recipe('hem'), { findPart: vi.fn(), edit: redEdit });
    expect(out).not.toBeNull();
    const top = await px(out!, CANVAS / 2, Math.round(CANVAS * 0.25));
    expect(top).toEqual([20, 30, 80]); // original navy
    const hem = await px(out!, CANVAS / 2, Math.round(CANVAS * 0.88));
    expect(hem[0]).toBeGreaterThan(200); // edited
    const editMask = (redEdit.mock.calls.at(-1) as unknown as [Uint8Array, Uint8Array])[1];
    expect((await sharp(Buffer.from(editMask)).metadata()).hasAlpha).toBe(true);
  });

  it('a named part: asks SAM 3 for it and edits only there', async () => {
    const findPart = vi.fn(async () => {
      const m = new Uint8Array(CANVAS * CANVAS);
      for (let y = 300; y < 700; y++) for (let x = 100; x < 250; x++) m[y * CANVAS + x] = 1; // a "sleeve"
      return m;
    });
    const out = await maskedConcept(new Uint8Array(await cutout()), v, recipe('sleeves'), { findPart, edit: redEdit });
    expect(findPart).toHaveBeenCalledWith(expect.any(Uint8Array), 'sleeves of the jacket');
    expect((await px(out!, 175, 500))[0]).toBeGreaterThan(200);
    expect(await px(out!, CANVAS / 2, CANVAS / 2)).toEqual([20, 30, 80]);
  });

  it('is null (the caller draws the whole Concept) for whole-garment recipes, or when the part is not found', async () => {
    const c = new Uint8Array(await cutout());
    expect(await maskedConcept(c, v, recipe('whole'), { findPart: vi.fn(), edit: redEdit })).toBeNull();
    expect(await maskedConcept(c, v, recipe(''), { findPart: vi.fn(), edit: redEdit })).toBeNull();
    expect(await maskedConcept(c, v, recipe('collar'), { findPart: vi.fn(async () => null), edit: redEdit })).toBeNull();
  });
});
