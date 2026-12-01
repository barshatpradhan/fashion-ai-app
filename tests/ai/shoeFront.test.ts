import { describe, it, expect, vi } from 'vitest';
import sharp from 'sharp';
import { shoeFrontView, FRONT_PROMPT } from '@/lib/ai/shoeFront';

// Owner, 2026-12-01: "the shoe should face front all together". The AI draws the shoe as a front-facing pair once.
const cutout = async () => new Uint8Array(await sharp({ create: { width: 300, height: 140, channels: 4, background: { r: 20, g: 20, b: 20, alpha: 1 } } }).png().toBuffer());
const white = async () => new Uint8Array(await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#ffffff' } }).png().toBuffer());

describe('shoeFrontView', () => {
  it('draws the pair facing the front from the shoe on a white square, then cuts the pair out', async () => {
    const draw = vi.fn(async () => white());
    const cut = vi.fn(async () => new Uint8Array([7]));
    expect(await shoeFrontView(await cutout(), { draw, cut })).toEqual(new Uint8Array([7]));
    const [square, prompt] = draw.mock.calls[0] as unknown as [Uint8Array, string];
    const meta = await sharp(Buffer.from(square)).metadata();
    expect([meta.width, meta.height]).toEqual([1024, 1024]);
    expect(prompt).toBe(FRONT_PROMPT);
    expect(prompt).toMatch(/pair seen straight from the front/);
    expect(prompt).toMatch(/toes pointing at the viewer/);
    expect((cut.mock.calls[0] as unknown as [Uint8Array, string])[1]).toBe('pair of shoes');
  });

  it('is null when drawing fails or nothing is cut out', async () => {
    expect(await shoeFrontView(await cutout(), { draw: async () => { throw new Error('busy'); }, cut: vi.fn() })).toBeNull();
    expect(await shoeFrontView(await cutout(), { draw: async () => white(), cut: async () => null })).toBeNull();
  });
});
