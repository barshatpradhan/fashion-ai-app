import { describe, it, expect, vi } from 'vitest';
import { uploadPicked, type UploadStore } from '@/lib/image/garmentUpload';
import type { PreparedImage } from '@/lib/image/prepare';

const U = 'user-1';
const prepared: PreparedImage = { jpeg: new Blob([new Uint8Array([1])], { type: 'image/jpeg' }), width: 800, height: 600, hash: 'h-original' };
const garment = {
  kind: 'garment' as const,
  cutout: new Blob([new Uint8Array([2])], { type: 'image/png' }),
  garmentJpeg: new Blob([new Uint8Array([3])], { type: 'image/jpeg' }),
  hash: 'h-garment',
};

function store(fail: string[] = []) {
  const written: { path: string; blob: Blob; type: string }[] = [];
  const s: UploadStore = {
    upload: vi.fn(async (path: string, blob: Blob, type: string) => {
      if (fail.some((f) => path.endsWith(f))) return false;
      written.push({ path, blob, type });
      return true;
    }),
  };
  return { s, written };
}

describe('uploadPicked', () => {
  it('a kept garment uploads the white-backed JPEG and the PNG, never the original; the hash is the garment\'s', async () => {
    const { s, written } = store();
    const r = await uploadPicked(U, prepared, garment, s);
    expect(written.map((w) => [w.blob, w.type])).toEqual([[garment.garmentJpeg, 'image/jpeg'], [garment.cutout, 'image/png']]);
    expect(written.some((w) => w.blob === prepared.jpeg)).toBe(false);
    expect(r.imagePath).toMatch(new RegExp(`^${U}/[^/]+\\.jpg$`));
    expect(r.cutoutPath).toBe(r.imagePath.replace(/\.jpg$/, '-cutout.png'));
    expect(r).toMatchObject({ imageHash: 'h-garment', isCutout: true, hero: garment.cutout, paths: [r.imagePath, r.cutoutPath] });
  });

  it('cutoutOnly ("I made this") uploads only the PNG', async () => {
    const { s, written } = store();
    const r = await uploadPicked(U, prepared, garment, s, { cutoutOnly: true });
    expect(written.map((w) => w.blob)).toEqual([garment.cutout]);
    expect(r.imagePath).toBe(r.cutoutPath);
    expect(r.paths).toEqual([r.cutoutPath]);
  });

  it('the whole photo uploads the original and its background-removed cut-out, as today', async () => {
    const { s, written } = store();
    const lifted = new Blob([new Uint8Array([4])], { type: 'image/png' });
    const r = await uploadPicked(U, prepared, { kind: 'whole' }, s, { lift: async () => lifted });
    expect(written.map((w) => w.blob)).toEqual([prepared.jpeg, lifted]);
    expect(r).toMatchObject({ imageHash: 'h-original', isCutout: true, hero: lifted });
  });

  it('the whole photo without a cut-out uses the original for both', async () => {
    const { s } = store();
    const r = await uploadPicked(U, prepared, { kind: 'whole' }, s, { lift: async () => null });
    expect(r.cutoutPath).toBe(r.imagePath);
    expect(r).toMatchObject({ isCutout: false, hero: prepared.jpeg, paths: [r.imagePath] });
  });

  it('a failed main upload throws image_not_found; a failed PNG falls back to the JPEG', async () => {
    await expect(uploadPicked(U, prepared, garment, store(['.jpg']).s)).rejects.toThrow('image_not_found');
    const r = await uploadPicked(U, prepared, garment, store(['-cutout.png']).s);
    expect(r.cutoutPath).toBe(r.imagePath);
    expect(r.paths).toEqual([r.imagePath]);
  });
});
