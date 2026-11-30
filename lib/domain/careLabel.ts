/** A care label's fibre composition, and which fibre counts as "the fibre" of a garment. */
import { FIBRES } from '@/lib/domain/vocabulary';

export type CompositionRow = { fibre: string; percent: number | null; listed: boolean };
export type CareLabel = { composition: CompositionRow[]; text: string; isLabel: boolean };

const fibres = new Set<string>(FIBRES);

/** Names printed on labels for fibres the app lists under another name. */
const LABEL_NAMES: Record<string, string> = {
  spandex: 'elastane', lycra: 'elastane', polyamide: 'nylon', 'tencel': 'lyocell',
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Lenient check of a model's answer: unknown fibres are kept as printed (listed: false), never invented. */
export function normalizeCareLabel(raw: unknown): CareLabel {
  const r = isObj(raw) ? raw : {};
  const rows = Array.isArray(r.composition) ? r.composition : [];
  const composition = rows.flatMap((c): CompositionRow[] => {
    if (!isObj(c) || typeof c.fibre !== 'string') return [];
    const printed = c.fibre.trim().toLowerCase();
    if (!printed) return [];
    const fibre = LABEL_NAMES[printed] ?? printed;
    const n = typeof c.percent === 'number' && Number.isFinite(c.percent) ? Math.min(100, Math.max(0, c.percent)) : null;
    return [{ fibre, percent: n, listed: fibres.has(fibre) }];
  });
  return { isLabel: r.is_label === true, text: typeof r.text === 'string' ? r.text : '', composition };
}

/**
 * The garment's fibre from its label: the highest-percent fibre that is on the list (a fibre with a percentage
 * outranks one without); with no percentages, the first listed fibre in printed order; null when none is listed.
 */
export function mainFibre(label: CareLabel): string | null {
  let best: CompositionRow | null = null;
  for (const c of label.composition) {
    if (!c.listed) continue;
    if (!best || (c.percent ?? -1) > (best.percent ?? -1)) best = c;
  }
  return best?.fibre ?? null;
}
