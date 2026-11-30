import { describe, it, expect } from 'vitest';
import { savePendingScan, takePendingScan } from '@/lib/ui/pendingScan';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const src = { imagePath: 'g/1.jpg', cutoutPath: 'g/1-cutout.png', imageHash: 'h' };

describe('pending guest scan', () => {
  it('is taken once', () => {
    const s = memory();
    savePendingScan(src, s);
    expect(takePendingScan(s)).toEqual(src);
    expect(takePendingScan(s)).toBeNull();
  });
  it('ignores junk and missing or throwing storage', () => {
    const s = memory();
    s.setItem('revivo:pendingScan', '{"imagePath":1}');
    expect(takePendingScan(s)).toBeNull();
    expect(takePendingScan(null)).toBeNull();
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
    expect(() => savePendingScan(src, broken)).not.toThrow();
    expect(takePendingScan(broken)).toBeNull();
  });
});
