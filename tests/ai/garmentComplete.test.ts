import { describe, it, expect, vi } from 'vitest';
import sharp from 'sharp';
import { completeGarment, COMPLETE_PROMPT } from '@/lib/ai/garmentComplete';

// Owner, 2026-12-03: cut-outs that lost part of the garment (cut off, or hidden by arms or a top) look broken in the
// closet and on the WOS figure. The AI redraws the same garment whole, once, and SAM 3 cuts the drawing out.
const cutout = async () => new Uint8Array(await sharp({ create: { width: 200, height: 320, channels: 4, background: { r: 60, g: 90, b: 140, alpha: 1 } } }).png().toBuffer());
const white = async () => new Uint8Array(await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#ffffff' } }).png().toBuffer());

describe('completeGarment', () => {
  it('redraws the cut-out on a white square, then cuts the garment out by its name', async () => {
    const draw = vi.fn(async () => white());
    const cut = vi.fn(async () => new Uint8Array([9]));
    expect(await completeGarment(await cutout(), 'Jeans', { draw, cut })).toEqual(new Uint8Array([9]));
    const [square, prompt] = draw.mock.calls[0] as unknown as [Uint8Array, string];
    const meta = await sharp(Buffer.from(square)).metadata();
    expect([meta.width, meta.height]).toEqual([1024, 1024]);
    expect(prompt).toBe(COMPLETE_PROMPT);
    const [jpeg, what] = cut.mock.calls[0] as unknown as [Uint8Array, string];
    expect((await sharp(Buffer.from(jpeg)).metadata()).format).toBe('jpeg');
    expect(what).toBe('jeans');
  });

  it('cuts out a nameless piece as "garment"', async () => {
    const cut = vi.fn(async () => new Uint8Array([1]));
    await completeGarment(await cutout(), '', { draw: async () => white(), cut });
    expect((cut.mock.calls[0] as unknown as [Uint8Array, string])[1]).toBe('garment');
  });

  it('asks for the same garment, whole, flat and front-on, with nothing added', () => {
    expect(COMPLETE_PROMPT).toMatch(/exact same garment/);
    expect(COMPLETE_PROMPT).toMatch(/complete/);
    expect(COMPLETE_PROMPT).toMatch(/laid flat/);
    expect(COMPLETE_PROMPT).toMatch(/front/);
    expect(COMPLETE_PROMPT).toMatch(/same colours, fabric, texture, print and details/);
    expect(COMPLETE_PROMPT).toMatch(/no people, no hands, no hangers, no text/);
  });

  // Live, 2026-12-03: SAM timed out on a denim jacket and the paid drawing was thrown away ("stylist is busy").
  it('when the cut fails, keeps the drawing by removing its plain white background', async () => {
    // A white square with a navy jacket-sized block in the middle, white inside it too (a collar), as the AI draws it.
    const drawn = new Uint8Array(await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#ffffff' } })
      .composite([
        { input: await sharp({ create: { width: 400, height: 500, channels: 3, background: '#1f2a44' } }).png().toBuffer(), left: 312, top: 262 },
        { input: await sharp({ create: { width: 60, height: 60, channels: 3, background: '#ffffff' } }).png().toBuffer(), left: 482, top: 482 },
      ]).png().toBuffer());
    const out = await completeGarment(await cutout(), 'Denim jacket', { draw: async () => drawn, cut: async () => null });
    expect(out).not.toBeNull();
    const { data, info } = await sharp(Buffer.from(out!)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
    expect(info.width).toBeGreaterThanOrEqual(400);
    expect(info.width).toBeLessThan(500);
    expect(alphaAt(0, 0)).toBe(0); // the white background is gone
    expect(alphaAt(Math.floor(info.width / 2), Math.floor(info.height / 2))).toBe(255); // white inside the garment stays
  });

  it('is null when drawing fails, nothing is left after the cut, or the AI takes too long', async () => {
    expect(await completeGarment(await cutout(), 'Jeans', { draw: async () => { throw new Error('busy'); }, cut: vi.fn() })).toBeNull();
    // An all-white drawing: SAM finds nothing and nothing is left once the white is removed.
    expect(await completeGarment(await cutout(), 'Jeans', { draw: async () => white(), cut: async () => null })).toBeNull();
    expect(await completeGarment(await cutout(), 'Jeans', { draw: () => new Promise<Uint8Array>(() => {}), cut: vi.fn(), timeoutMs: 10 })).toBeNull();
  });
});
