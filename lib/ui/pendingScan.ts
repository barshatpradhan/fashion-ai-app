/**
 * The photo a guest uploaded before they had an account. Nothing is analysed for guests, so it is kept in
 * this browser and /scan runs the scan as soon as they sign up (the guest is converted in place, so the
 * photo is already theirs). Storage can be missing or blocked: every call is safe.
 */
import type { ScanSource } from '@/components/ResultView';

const KEY = 'revivo:pendingScan';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): Store | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

export function savePendingScan(source: ScanSource, s: Store | null = store()): void {
  try {
    s?.setItem(KEY, JSON.stringify(source));
  } catch {
    // Without storage the guest uploads the photo again after signing up.
  }
}

export function takePendingScan(s: Store | null = store()): ScanSource | null {
  try {
    const raw = s?.getItem(KEY);
    if (!raw) return null;
    s?.removeItem(KEY);
    const v = JSON.parse(raw) as Partial<ScanSource>;
    return typeof v.imagePath === 'string' && typeof v.cutoutPath === 'string' && typeof v.imageHash === 'string'
      ? { imagePath: v.imagePath, cutoutPath: v.cutoutPath, imageHash: v.imageHash }
      : null;
  } catch {
    return null;
  }
}
