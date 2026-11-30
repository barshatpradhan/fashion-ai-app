/** Fibre (what cloth is made of) vs fabric (how it is made): lookups and the read-time mapping for old scans. */
import { FIBRES, FABRICS } from '@/lib/domain/vocabulary';

const fibres = new Set<string>(FIBRES);
const fabrics = new Set<string>(FABRICS);
const norm = (w: string) => w.trim().toLowerCase();

export const isFibre = (w: string): boolean => fibres.has(norm(w));
export const isFabric = (w: string): boolean => fabrics.has(norm(w));

/**
 * Before 2026-11-30 one "fabric" word held either a fibre (cotton) or a fabric (denim). Read an old value as
 * the fibre when it is one, as the fabric when it is one, else as nothing. Nothing stored is rewritten.
 */
export function splitLegacyFabric(value: string | null | undefined): { fabric: string | null; fibre: string | null } {
  const v = value ? norm(value) : '';
  if (fibres.has(v)) return { fabric: null, fibre: v };
  if (fabrics.has(v)) return { fabric: v, fibre: null };
  return { fabric: null, fibre: null };
}
