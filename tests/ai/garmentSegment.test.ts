import { describe, it, expect, vi } from 'vitest';
import sharp from 'sharp';
import {
  segmentGarment, segmentPartMask, garmentPrompt, closetPrompt, keepMainParts, SAM3_URL, MIN_SEGMENT_SCORE,
} from '@/lib/ai/garmentSegment';
import type { VisionResult } from '@/lib/ai/visionSchema';

// Owner, 2026-12-01: background removal kept the person (and their face) in worn photos, and the in-browser picker's
// masks were blocky. The server now cuts the garment itself out by name (SAM 3 on fal.ai, text prompt).

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3]);

/** A w×h RGBA PNG whose opaque pixels are the given rectangles. */
async function png(w: number, h: number, rects: [number, number, number, number][]): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 4);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) raw.set([20, 20, 20, 255], (y * w + x) * 4);
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}
const answer = (pngBytes: Buffer, score = 0.93) => new Response(JSON.stringify({
  masks: [{ url: `data:image/png;base64,${pngBytes.toString('base64')}`, content_type: 'image/png' }],
  metadata: [{ index: 0, score }], scores: [score],
}), { status: 200, headers: { 'content-type': 'application/json' } });

describe('segmentGarment', () => {
  it('asks SAM 3 for the named garment with the photo inline, and returns a cropped transparent PNG', async () => {
    const mask = await png(100, 100, [[20, 30, 60, 90]]);
    const fetch = vi.fn(async () => answer(mask));
    const out = await segmentGarment(JPEG, 'burgundy jumpsuit', { key: 'k', fetch });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(SAM3_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe('Key k');
    expect(JSON.parse(init.body as string)).toMatchObject({
      image_url: `data:image/jpeg;base64,${Buffer.from(JPEG).toString('base64')}`, prompt: 'burgundy jumpsuit',
      apply_mask: true, output_format: 'png', sync_mode: true, include_scores: true,
    });
    const meta = await sharp(Buffer.from(out!)).metadata();
    expect(meta.format).toBe('png');
    expect(meta.hasAlpha).toBe(true);
    // Cropped to the garment (40×60) plus a small margin, not the whole 100×100 frame.
    expect(meta.width).toBeLessThan(50);
    expect(meta.height).toBeLessThan(70);
  });

  it('is null when SAM 3 is not confident it found the garment', async () => {
    const mask = await png(50, 50, [[10, 10, 40, 40]]);
    expect(await segmentGarment(JPEG, 'jacket', { key: 'k', fetch: async () => answer(mask, MIN_SEGMENT_SCORE - 0.01) })).toBeNull();
  });

  it('is null when nothing was found, fal refuses, or the call fails', async () => {
    const empty = new Response(JSON.stringify({ masks: [] }), { status: 200 });
    expect(await segmentGarment(JPEG, 'jacket', { key: 'k', fetch: async () => empty })).toBeNull();
    expect(await segmentGarment(JPEG, 'jacket', { key: 'k', fetch: async () => new Response('no', { status: 403 }) })).toBeNull();
    expect(await segmentGarment(JPEG, 'jacket', { key: 'k', fetch: async () => { throw new Error('network'); } })).toBeNull();
    const blank = await png(40, 40, []);
    expect(await segmentGarment(JPEG, 'jacket', { key: 'k', fetch: async () => answer(blank) })).toBeNull();
  });
});

describe('keepMainParts', () => {
  it('drops small stray specks far from the garment, keeps the garment and its sizeable parts', () => {
    const w = 20, h = 20;
    const alpha = new Uint8ClampedArray(w * h);
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) alpha[y * w + x] = 255;
    };
    fill(2, 2, 12, 14); // the garment body (120 px)
    fill(14, 2, 18, 10); // a sleeve cut off by an arm in front of it (32 px): kept
    fill(17, 17, 18, 18); // a stray speck (1 px): dropped
    const out = keepMainParts(alpha, w, h);
    expect(out[5 * w + 5]).toBe(255);
    expect(out[5 * w + 15]).toBe(255);
    expect(out[17 * w + 17]).toBe(0);
  });
});

describe('prompts', () => {
  const v = (o: Partial<VisionResult>) => ({ garment_type: 'jumpsuit', colors: [{ name: 'Burgundy', hex: '5A0F1E' }], ...o }) as VisionResult;
  it('a scan names the main colour and the garment type', () => {
    expect(garmentPrompt(v({}))).toBe('burgundy jumpsuit');
    expect(garmentPrompt(v({ colors: [] }))).toBe('jumpsuit');
    expect(garmentPrompt(v({ garment_type: '' , colors: [] }))).toBe('garment');
  });
  it('a closet piece uses its garment-type tag, else its name, else "garment"', () => {
    expect(closetPrompt(['black', 'skirt', 'wool'], 'Party piece')).toBe('skirt');
    expect(closetPrompt(['wool'], 'Black maxi skirt')).toBe('black maxi skirt');
    expect(closetPrompt([], '')).toBe('garment');
    // An accessory is cut out by what it is.
    expect(closetPrompt(['boots', 'leather'], 'My favourites')).toBe('boots');
    expect(closetPrompt(['earrings'], '')).toBe('earrings');
  });
});

// Masked Concept editing (owner, 2026-12-01): SAM 3 finds the part a recipe changes, as a mask aligned to the image.
describe('segmentPartMask', () => {
  /** A w×h RGB mask image: white inside the rectangles (SAM 3 with apply_mask off). */
  const maskImg = (w: number, h: number, rects: [number, number, number, number][]) => {
    const raw = Buffer.alloc(w * h * 3);
    for (const [x0, y0, x1, y1] of rects) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) raw.set([255, 255, 255], (y * w + x) * 3);
    return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  };
  const reply = (masks: Buffer[], scores: number[]) => new Response(JSON.stringify({
    masks: masks.map((b) => ({ url: `data:image/png;base64,${b.toString('base64')}` })), scores,
  }), { status: 200 });

  it('joins every confident mask (both sleeves) into one 0/1 mask the size asked for, and asks without applying it', async () => {
    const left = await maskImg(40, 40, [[0, 10, 10, 30]]), right = await maskImg(40, 40, [[30, 10, 40, 30]]), weak = await maskImg(40, 40, [[15, 0, 25, 5]]);
    const fetch = vi.fn(async () => reply([left, right, weak], [0.95, 0.9, 0.2]));
    const m = await segmentPartMask(new Uint8Array([1]), 'sleeves of the jacket', 40, { key: 'k', fetch });
    expect(m![20 * 40 + 5]).toBe(1);
    expect(m![20 * 40 + 35]).toBe(1);
    expect(m![2 * 40 + 20]).toBe(0); // the low-score mask is left out
    expect(JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({
      prompt: 'sleeves of the jacket', apply_mask: false, return_multiple_masks: true,
    });
  });

  it('is null when nothing confident is found or the call fails', async () => {
    const one = await maskImg(40, 40, [[0, 0, 5, 5]]);
    expect(await segmentPartMask(new Uint8Array([1]), 'collar of the shirt', 40, { key: 'k', fetch: async () => reply([one], [0.1]) })).toBeNull();
    expect(await segmentPartMask(new Uint8Array([1]), 'collar of the shirt', 40, { key: 'k', fetch: async () => { throw new Error('x'); } })).toBeNull();
  });
});
