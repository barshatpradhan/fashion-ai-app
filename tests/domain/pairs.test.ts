import { describe, it, expect } from 'vitest';
import { toeSide, PAIR_SLOTS, pairBoxes } from '@/lib/domain/pairs';
import { SLOT_BOX } from '@/lib/domain/slots';

// Owner, 2026-12-01: "make the shoe face the right direction and single side upload duplicate the other side too".
// One shoe or one earring is shown as a pair, and each shoe's toe points outward.

/** A side-view shoe as alpha: a sole along the bottom, and a tall heel/shaft at one end. */
function shoe(heelAt: 'left' | 'right', w = 40, h = 20): Uint8ClampedArray {
  const a = new Uint8ClampedArray(w * h);
  for (let x = 0; x < w; x++) for (let y = h - 6; y < h; y++) a[y * w + x] = 255; // sole and toe box
  const x0 = heelAt === 'left' ? 0 : w - 12;
  for (let x = x0; x < x0 + 12; x++) for (let y = 0; y < h; y++) a[y * w + x] = 255; // heel and shaft
  return a;
}

describe('toeSide', () => {
  it('the toe is at the lower end, away from the tall heel', () => {
    expect(toeSide(shoe('left'), 40, 20)).toBe('right');
    expect(toeSide(shoe('right'), 40, 20)).toBe('left');
  });
  it('no clear answer (a flat or empty image) is null', () => {
    expect(toeSide(new Uint8ClampedArray(40 * 20).fill(255), 40, 20)).toBeNull();
    expect(toeSide(new Uint8ClampedArray(40 * 20), 40, 20)).toBeNull();
  });
});

describe('pairBoxes', () => {
  it('shoes and earrings are pairs; the two boxes sit side by side inside the slot', () => {
    expect([...PAIR_SLOTS].sort()).toEqual(['ears', 'shoes']);
    const box = SLOT_BOX.shoes;
    const [l, r] = pairBoxes(box);
    expect(l.x).toBeCloseTo(box.x);
    expect(r.x + r.w).toBeCloseTo(box.x + box.w);
    expect(l.x + l.w).toBeLessThanOrEqual(r.x);
  });
});
