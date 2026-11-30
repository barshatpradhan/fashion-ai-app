import { describe, it, expect } from 'vitest';
import { realSize } from '@/lib/ui/garmentSize';

// Pieces in the closet room are drawn at one shared scale from typical real sizes, so a jacket and a pair of
// jeans on the same rail look like they would on a real rail (not each stretched to fill the same box).
describe('realSize (typical garment size laid flat, in cm)', () => {
  const jacket = realSize('clothing', 'Denim jacket');
  const jeans = realSize('clothing', 'Black jeans');

  it('jeans hang longer than a jacket, and a jacket is wider than jeans', () => {
    expect(jeans.h).toBeGreaterThan(jacket.h * 1.3);
    expect(jacket.w).toBeGreaterThan(jeans.w);
  });

  it('a coat or a dress is longer than a jacket; a jumpsuit is longest; shorts and skirts are short', () => {
    expect(realSize('clothing', 'Wool coat').h).toBeGreaterThan(jacket.h);
    expect(realSize('clothing', 'Linen dress').h).toBeGreaterThan(jacket.h);
    expect(realSize('clothing', 'Jumpsuit').h).toBeGreaterThan(realSize('clothing', 'Linen dress').h);
    expect(realSize('clothing', 'Denim shorts').h).toBeLessThan(jacket.h);
    expect(realSize('clothing', 'Pleated skirt').h).toBeLessThan(jeans.h);
  });

  it('reads the name and tags in any case; an unknown top gets a sensible t-shirt size', () => {
    expect(realSize('clothing', 'New piece jeans denim')).toEqual(jeans);
    expect(realSize('clothing', 'Mystery piece')).toEqual(realSize('clothing', 'T-shirt'));
  });

  it('accessories and shoes are small', () => {
    expect(realSize('accessory', 'Canvas tote').h).toBeLessThan(jacket.h);
    expect(realSize('accessory', 'Bucket hat').h).toBeLessThan(realSize('accessory', 'Canvas tote').h);
    expect(realSize('clothing', 'Leather boots').h).toBeLessThan(realSize('clothing', 'T-shirt').h);
  });
});
