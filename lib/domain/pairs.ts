/**
 * Pieces worn as a pair (owner, 2026-12-01): one uploaded shoe or earring is shown twice, left and right, and each shoe
 * is turned so its toe points outward. Pure: the figure reads the image's alpha and asks which end is the toe.
 */
import type { Box, Slot } from '@/lib/domain/slots';

export const PAIR_SLOTS: ReadonlySet<Slot> = new Set<Slot>(['shoes', 'ears']);

/** The left and right halves of a slot's box, with a small gap between them. */
export function pairBoxes(b: Box): [Box, Box] {
  const gap = b.w * 0.08;
  const w = (b.w - gap) / 2;
  return [{ ...b, w }, { ...b, x: b.x + w + gap, w }];
}

const ON = 128;

/**
 * Which end of a side-view shoe is the toe: the heel end stands taller (and a boot's shaft is taller still), so the
 * toe is the end whose outer quarter reaches less high. Null when the ends are about the same or nothing is there.
 */
export function toeSide(alpha: Uint8ClampedArray, w: number, h: number): 'left' | 'right' | null {
  const quarter = Math.max(1, Math.floor(w / 4));
  /** How high the opaque pixels reach in these columns: rows from the top to the first opaque one, averaged. */
  const reach = (from: number, to: number): number | null => {
    let sum = 0, n = 0;
    for (let x = from; x < to; x++) {
      let top = -1;
      for (let y = 0; y < h; y++) if (alpha[y * w + x] >= ON) { top = y; break; }
      if (top >= 0) { sum += h - top; n++; }
    }
    return n ? sum / n : null;
  };
  const left = reach(0, quarter);
  const right = reach(w - quarter, w);
  if (left === null || right === null) return null;
  if (Math.abs(left - right) < h * 0.15) return null;
  return left < right ? 'left' : 'right';
}
