/** Fibre (what cloth is made of) vs fabric (how it is made): lookups and the read-time mapping for old scans. */
import { FIBRES, FABRICS } from '@/lib/domain/vocabulary';
import { confirmedFromCorrections, type CorrectionRow } from '@/lib/domain/corrections';
import type { CompositionRow } from '@/lib/domain/careLabel';
import type { Confirmed } from '@/lib/domain/types';
import type { VisionResult } from '@/lib/ai/visionSchema';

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

export type FibreSource = 'vision' | 'label' | 'user';

/** The scan columns that decide the material (scans.fabric_final, fibre_final, fibre_source, label_composition). */
export type MaterialScan = {
  fabricFinal: string | null;
  fibreFinal: string | null;
  fibreSource: FibreSource | null;
  labelComposition: CompositionRow[] | null;
};

export type Material = {
  fabric: string | null;
  fibre: string | null;
  fibreSource: FibreSource | null;
  /** The AI's own name for a fabric not on the list (shown as "(AI reading)"); null otherwise. */
  seenAs: string | null;
  /** The care label's composition, when one was read. */
  composition: CompositionRow[] | null;
};

/**
 * Corrections plus the scan's stored fibre. scans.fibre_final with source label or user is always the latest
 * of the two (a label read and a fibre correction both write it), so it is the confirmed fibre.
 */
export function confirmedForScan(rows: CorrectionRow[], scan: Pick<MaterialScan, 'fibreFinal' | 'fibreSource'>): Confirmed {
  const c = confirmedFromCorrections(rows);
  if (scan.fibreFinal && (scan.fibreSource === 'label' || scan.fibreSource === 'user')) return { ...c, fibre: scan.fibreFinal };
  return c;
}

/**
 * What the garment is made of, for display. Fibre: the stored label/user fibre, else a user correction (an old
 * "fabric" correction that names a fibre counts), else the vision fibre, else an old fibre word read as the
 * fabric. Fabric: the first of the user correction, the stored fabric and the vision guess, if it is a fabric.
 */
export function effectiveMaterial(v: VisionResult, scan: MaterialScan, c: Confirmed): Material {
  const fabricRaw = c.fabric ?? scan.fabricFinal ?? v.fabric_guess.value;
  const fabric = fabricRaw && isFabric(fabricRaw) ? norm(fabricRaw) : null;

  let fibre: string | null = null;
  let fibreSource: FibreSource | null = null;
  const pick = (value: string | null | undefined, source: FibreSource) => {
    if (!fibre && value && isFibre(value)) { fibre = norm(value); fibreSource = source; }
  };
  if (scan.fibreSource === 'label' || scan.fibreSource === 'user') pick(scan.fibreFinal, scan.fibreSource);
  pick(c.fibre, 'user');
  pick(splitLegacyFabric(c.fabric).fibre, 'user');
  pick(scan.fibreFinal, 'vision');
  pick(v.fibre_guess?.value, 'vision');
  pick(splitLegacyFabric(scan.fabricFinal ?? v.fabric_guess.value).fibre, 'vision');

  // Only a genuinely off-list name counts: a listed word, or the guess itself echoed back, is not an "AI reading".
  const seen = v.fabric_seen_as ? norm(v.fabric_seen_as) : '';
  const offList = seen && !isFabric(seen) && !isFibre(seen) && seen !== norm(v.fabric_guess.value);
  const seenAs = !c.fabric && offList ? seen : null;
  return { fabric, fibre, fibreSource, seenAs, composition: scan.labelComposition };
}

/** The fibre columns of a scans row (0015); label_composition is stored as { composition, text }. */
export function storedFibre(row: Record<string, unknown>): Pick<MaterialScan, 'fibreFinal' | 'fibreSource' | 'labelComposition'> {
  const src = row.fibre_source;
  const label = row.label_composition as { composition?: unknown } | null | undefined;
  return {
    fibreFinal: typeof row.fibre_final === 'string' ? row.fibre_final : null,
    fibreSource: src === 'vision' || src === 'label' || src === 'user' ? src : null,
    labelComposition: Array.isArray(label?.composition) ? (label.composition as CompositionRow[]) : null,
  };
}
