/** Pure helpers for the Result screen (kept out of components so they are unit-testable). */
import { FABRICS } from '@/lib/domain/vocabulary';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';
import { splitLegacyFabric, type Material } from '@/lib/domain/material';
import type { CompositionRow } from '@/lib/domain/careLabel';
import { sourceSites } from '@/lib/domain/sources';

export { firstSentence } from '@/lib/domain/redact';

/**
 * Fabric choices for the confirm tap: the guess first, then alternatives, deduplicated, limited to the
 * fabric vocabulary (/api/correct rejects anything else) and to three choices.
 */
export function fabricChoices(guess: string, alternatives: string[], max = 3): string[] {
  const allowed = new Set<string>(FABRICS);
  const out: string[] = [];
  for (const raw of [guess, ...alternatives]) {
    const v = raw.trim().toLowerCase();
    if (allowed.has(v) && !out.includes(v)) out.push(v);
    if (out.length === max) break;
  }
  return out;
}

/** "breton-stripe" -> "Breton stripe". */
export function humanize(s: string): string {
  const t = s.replace(/[-_]+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

export function safeHex(hex: string): string | null {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.trim()) ? hex.trim() : null;
}

/** Only http(s) links are rendered (never javascript: or data: from stored content). */
export function safeUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export type FeatureLabel = { label: string; value: string };

/** Up to `max` short labels describing what the vision step saw; `garmentType` is the user-corrected type. */
export function featureLabels(v: VisionResult, max = 6, garmentType: string = v.garment_type): FeatureLabel[] {
  const out: FeatureLabel[] = [{ label: 'Type', value: humanize(garmentType) }];
  if (v.pattern) out.push({ label: 'Pattern', value: humanize(v.pattern) });
  for (const [part, value] of Object.entries(v.parts)) {
    if (value) out.push({ label: humanize(part), value: humanize(value) });
  }
  for (const t of v.visible_techniques) out.push({ label: 'Technique', value: humanize(t) });
  return out.filter((f) => f.value).slice(0, max);
}

/** The fabric note for exactly this fabric, or null: a note is labelled "About <fabric>", so it must be that fabric's. */
export function fabricNoteFor(notes: KbEntry[], fabric: string): KbEntry | null {
  const f = fabric.trim().toLowerCase();
  return notes.find((n) => n.tags.some((t) => t.toLowerCase() === f)) ?? null;
}

/** History is shown only when it carries at least one linkable source. */
export function verifiedHistory(history: KbEntry[]): KbEntry[] {
  return history.filter((h) => (h.sources ?? []).some((s) => safeUrl(s.url)));
}

export function splitRecipes<T extends { id: string }>(recipes: T[], freeRecipeId: string | null) {
  const free = recipes.find((r) => r.id === freeRecipeId) ?? null;
  return { free, others: recipes.filter((r) => r !== free) };
}

/**
 * The profile for this fabric and for this fibre, each matched by its own word (kb_fabrics.fabric), never by a
 * shared tag: a denim profile tagged "cotton" is not the cotton profile.
 */
export function materialNotes(
  notes: KbEntry[], material: { fabric: string | null; fibre: string | null },
): { fabric: KbEntry | null; fibre: KbEntry | null } {
  const own = (word: string | null) => {
    if (!word) return null;
    const w = word.trim().toLowerCase();
    return notes.find((n) => (n.fabric ?? n.tags[0] ?? '').toLowerCase() === w) ?? null;
  };
  return { fabric: own(material.fabric), fibre: own(material.fibre) };
}

/** Below this the vision fibre is a guess worth checking against the care label (same bar as the fabric confirm). */
export const FIBRE_SURE_THRESHOLD = 0.7;

/** A response from before the server sent `material`: read its one word as a fibre or a fabric. */
export function legacyMaterial(word: string): Material {
  const { fabric, fibre } = splitLegacyFabric(word);
  return {
    fabric: fabric ?? (fibre ? null : word || null), fibre, fibreSource: fibre ? 'vision' : null, seenAs: null, composition: null,
  };
}

/** "Denim · Cotton", "Bouclé (AI reading) · Wool", or just one side when the other is unknown. */
export function materialLine(m: Material): string {
  const fabric = m.seenAs ? `${humanize(m.seenAs)} (AI reading)` : m.fabric ? humanize(m.fabric) : '';
  return [fabric, m.fibre ? humanize(m.fibre) : ''].filter(Boolean).join(' · ');
}

/** "98% cotton, 2% elastane"; fibres without a printed percentage are listed by name. */
export function compositionText(rows: CompositionRow[]): string {
  return rows.map((r) => (r.percent === null ? r.fibre : `${r.percent}% ${r.fibre}`)).join(', ');
}

export type ProfileHistory = { text: string; sources: { citation: string; url: string }[] };

/** A profile's history, only with at least two safe sources from different sites (the publishing rule). */
export function profileHistory(e: KbEntry): ProfileHistory | null {
  if (!e.history) return null;
  const sources = (e.historySources ?? []).flatMap((s) => {
    const url = safeUrl(s.url);
    return url ? [{ ...s, url }] : [];
  });
  if (sources.length < 2 || sourceSites(sources) < 2) return null;
  return { text: e.history, sources: sources.map(({ citation, url }) => ({ citation, url })) };
}

/**
 * A garment history card's title, from the knowledge entry it belongs to ("About the coat" -> "The coat"), never the
 * scanned garment's name: a puffer jacket must not present the coat entry's history as its own (owner, 2026-12-01).
 */
export function garmentHistoryTitle(note: { title: string }): string {
  const t = note.title.replace(/^about\s+/i, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : note.title;
}
