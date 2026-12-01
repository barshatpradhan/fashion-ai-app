import { describe, it, expect } from 'vitest';
import { bandMask, dilate, feather, partPrompt, compositeEdit, garmentBox, CANVAS } from '@/lib/ai/conceptMask';

// Owner, 2026-12-01: masked Concept editing. Only the part a recipe changes is redrawn; everything outside it is the
// original garment, pixel for pixel.

const W = 20, H = 20;
const at = (m: Uint8Array, x: number, y: number) => m[y * W + x];

describe('garmentBox', () => {
  it('finds the garment on white by its non-white pixels', () => {
    const rgba = new Uint8Array(W * H * 4).fill(255);
    for (let y = 4; y < 16; y++) for (let x = 6; x < 14; x++) rgba.set([20, 20, 60, 255], (y * W + x) * 4);
    expect(garmentBox(rgba, W, H)).toEqual({ x: 6, y: 4, w: 8, h: 12 });
  });
});

describe('bandMask', () => {
  const box = { x: 5, y: 2, w: 10, h: 16 };
  it('hem: a band across the bottom of the garment, reaching a little below it', () => {
    const m = bandMask(box, 'hem', W, H);
    expect(at(m, 10, 17)).toBe(1);
    expect(at(m, 10, 19)).toBe(1); // below the old hem: a shorter or frayed hem may end there
    expect(at(m, 10, 8)).toBe(0);
  });
  it('lower: the lower half of the garment; upper: the top part', () => {
    expect(at(bandMask(box, 'lower', W, H), 10, 12)).toBe(1);
    expect(at(bandMask(box, 'lower', W, H), 10, 4)).toBe(0);
    expect(at(bandMask(box, 'upper', W, H), 10, 4)).toBe(1);
    expect(at(bandMask(box, 'upper', W, H), 10, 14)).toBe(0);
  });
});

describe('dilate and feather', () => {
  it('dilate grows the area by r pixels', () => {
    const m = new Uint8Array(W * H); m[10 * W + 10] = 1;
    const d = dilate(m, W, H, 2);
    expect(at(d, 12, 10)).toBe(1);
    expect(at(d, 13, 10)).toBe(0);
  });
  it('feather gives a soft 0-255 edge, full inside and zero far outside', () => {
    const m = new Uint8Array(W * H); for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) m[y * W + x] = 1;
    const f = feather(m, W, H, 2);
    expect(f[10 * W + 10]).toBe(255);
    expect(f[10 * W + 0]).toBe(0);
    expect(f[10 * W + 5]).toBeGreaterThan(0);
    expect(f[10 * W + 5]).toBeLessThan(255);
  });
});

describe('compositeEdit', () => {
  it('outside the edit area the result is the original exactly; inside it is the edit', () => {
    const orig = new Uint8Array(W * H * 4).fill(10), edited = new Uint8Array(W * H * 4).fill(200);
    const soft = new Uint8Array(W * H); for (let i = 0; i < 50; i++) soft[i] = 255;
    const out = compositeEdit(orig, edited, soft);
    expect(out[0]).toBe(200);
    expect(out[(W * H - 1) * 4]).toBe(10);
    expect(out[(W * H - 1) * 4 + 3]).toBe(255);
  });
});

describe('partPrompt', () => {
  it('names the part of this garment for SAM 3', () => {
    expect(partPrompt('sleeves', 'denim jacket')).toBe('sleeves of the denim jacket');
    expect(partPrompt('knees', 'jeans')).toBe('knees of the jeans');
  });
  it('the canvas is the image model\'s square', () => expect(CANVAS).toBe(1024));
});

// Seen live (2026-12-01): the image model's "white" in the edited area was a light grey, leaving a ghost of the removed
// long sleeves. Inside the edit area, near-white becomes the canvas white; outside it nothing changes.
describe('whitenEditedBackground', () => {
  it('turns near-white to white only where the edit reached', async () => {
    const { whitenEditedBackground } = await import('@/lib/ai/conceptMask');
    const rgba = new Uint8Array(2 * 4);
    rgba.set([240, 241, 239, 255], 0); // light grey ghost, inside the edit
    rgba.set([240, 241, 239, 255], 4); // the same grey, outside it (the original's own shading)
    const out = whitenEditedBackground(rgba, new Uint8Array([255, 0]));
    expect(Array.from(out.slice(0, 4))).toEqual([255, 255, 255, 255]);
    expect(Array.from(out.slice(4, 8))).toEqual([240, 241, 239, 255]);
  });
  it('leaves real colour alone, even inside the edit', async () => {
    const { whitenEditedBackground } = await import('@/lib/ai/conceptMask');
    const out = whitenEditedBackground(new Uint8Array([30, 40, 90, 255]), new Uint8Array([255]));
    expect(Array.from(out)).toEqual([30, 40, 90, 255]);
  });
});
