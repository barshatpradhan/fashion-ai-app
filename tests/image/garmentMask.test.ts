import { describe, it, expect } from 'vitest';
import {
  selectionShare, cleanMask, composeGarment, cutGarment, maskBox, MIN_SELECTION_SHARE, type Mask, type PixelIO,
} from '@/lib/image/garmentMask';

/** A width×height mask with the given rectangles set to 255. */
function mask(width: number, height: number, rects: [number, number, number, number][]): Mask {
  const alpha = new Uint8ClampedArray(width * height);
  for (const [x0, y0, w, h] of rects) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) alpha[y * width + x] = 255;
  }
  return { alpha, width, height };
}
const at = (m: Mask, x: number, y: number) => m.alpha[y * m.width + x];

/** A solid-colour RGBA image. */
function solid(width: number, height: number, [r, g, b]: [number, number, number]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) px.set([r, g, b, 255], i * 4);
  return px;
}

describe('selection', () => {
  it('selectionShare is the share of the photo selected', () => {
    expect(selectionShare(mask(100, 100, [[0, 0, 10, 10]]))).toBeCloseTo(0.01);
    expect(MIN_SELECTION_SHARE).toBe(0.01);
  });

  it('maskBox hugs the selection, even for a white garment (it reads the mask, not the colours)', () => {
    expect(maskBox(mask(50, 40, [[10, 5, 20, 15]]))).toEqual({ x: 10, y: 5, width: 20, height: 15 });
    expect(maskBox(mask(10, 10, []))).toBeNull();
  });
});

describe('cleanMask', () => {
  it('fills a small hole inside the selection', () => {
    const m = mask(100, 100, [[20, 20, 60, 60]]);
    for (let y = 49; y < 51; y++) for (let x = 49; x < 51; x++) m.alpha[y * 100 + x] = 0;
    expect(at(cleanMask(m), 50, 50)).toBe(255);
  });

  it('softens the edge and leaves far-away pixels empty', () => {
    const c = cleanMask(mask(100, 100, [[20, 20, 60, 60]]));
    const edge = [at(c, 19, 50), at(c, 20, 50), at(c, 79, 50), at(c, 80, 50)];
    expect(edge.some((v) => v > 0 && v < 255)).toBe(true);
    expect(at(c, 5, 5)).toBe(0);
    expect(at(c, 50, 50)).toBe(255);
  });
});

describe('composeGarment', () => {
  it('keeps colour inside; white outside in onWhite; transparent outside in cutout; box hugs the mask', () => {
    const m = mask(10, 10, [[2, 3, 4, 5]]);
    const { cutout, onWhite, box } = composeGarment(solid(10, 10, [200, 30, 40]), m);
    const px = (a: Uint8ClampedArray, x: number, y: number) => [...a.slice((y * 10 + x) * 4, (y * 10 + x) * 4 + 4)];
    expect(px(cutout, 3, 4)).toEqual([200, 30, 40, 255]);
    expect(px(cutout, 0, 0)[3]).toBe(0);
    expect(px(onWhite, 3, 4)).toEqual([200, 30, 40, 255]);
    expect(px(onWhite, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(box).toEqual({ x: 2, y: 3, width: 4, height: 5 });
  });

  it('blends a half-transparent edge pixel towards white', () => {
    const m = mask(2, 1, [[0, 0, 1, 1]]);
    m.alpha[1] = 128;
    const { onWhite } = composeGarment(solid(2, 1, [0, 0, 0]), m);
    expect(onWhite[4]).toBeGreaterThan(100);
    expect(onWhite[4]).toBeLessThan(160);
  });
});

describe('cutGarment', () => {
  const io: PixelIO = {
    decode: async () => ({ rgba: solid(20, 20, [10, 120, 200]), width: 20, height: 20 }),
    encodePng: async (rgba, w, h) => new Blob([new Uint8Array([w, h, ...rgba.slice(0, 8)])], { type: 'image/png' }),
    encodeJpeg: async (rgba, w, h) => new Blob([new Uint8Array([w, h, ...rgba])], { type: 'image/jpeg' }),
    sha256Hex: async (bytes) => [...new Uint8Array(bytes)].reduce((s, b) => (s * 31 + b) % 1e9, 7).toString(16),
  };
  const jpeg = new Blob([new Uint8Array([1])], { type: 'image/jpeg' });

  it('returns a PNG cut-out, a JPEG and the JPEG hash; same inputs give the same hash', async () => {
    const a = await cutGarment(jpeg, mask(20, 20, [[5, 5, 6, 6]]), io);
    const b = await cutGarment(jpeg, mask(20, 20, [[5, 5, 6, 6]]), io);
    expect(a.cutout.type).toBe('image/png');
    expect(a.garmentJpeg.type).toBe('image/jpeg');
    expect(a.hash).toBe(b.hash);
  });

  it('crops both to the selection, and a different selection gives a different hash', async () => {
    const a = await cutGarment(jpeg, mask(20, 20, [[5, 5, 6, 6]]), io);
    const c = await cutGarment(jpeg, mask(20, 20, [[2, 2, 10, 4]]), io);
    expect([...new Uint8Array(await a.garmentJpeg.arrayBuffer()).slice(0, 2)]).toEqual([6, 6]);
    expect(c.hash).not.toBe(a.hash);
  });
});
