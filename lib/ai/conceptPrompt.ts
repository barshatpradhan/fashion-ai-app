import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';
import { KNIT_FABRICS } from '@/lib/domain/vocabulary';
import { transforms } from '@/lib/domain/matching';

/**
 * The Concept-image brief, built only from data already stored (the scan's reading and the recipe's
 * `result` line): no extra AI call. With the photo, the model edits this garment; without it (photo
 * deleted, or a provider without image input), it draws it from the same description.
 */

const DETAIL = /print|graphic|logo|text|letter|embroider|motif|pattern|stripe|check|plaid|floral|appliqu/i;
const PLAIN = /^(solid|plain|none|)$/i;
const DETAIL_TAGS = new Set(['graphic', 'stripes', 'plaid', 'checks', 'floral', 'polka-dot', 'animal-print', 'embroidery']);

/** What the scan saw printed, woven or embroidered on the garment, in its own words. */
export function printDetails(v: VisionResult): string[] {
  const parts = Object.values(v.parts ?? {}).filter((p) => DETAIL.test(p));
  const pattern = v.pattern && !PLAIN.test(v.pattern.trim()) && !parts.some((p) => p.includes(v.pattern)) ? [v.pattern] : [];
  return [...parts, ...pattern];
}

/** High input fidelity costs more: use it only when there is lettering, a logo or a pattern to keep. */
export function needsHighFidelity(v: VisionResult): boolean {
  return printDetails(v).length > 0 || v.tags.some((t) => DETAIL_TAGS.has(t)) || v.named_styles.length > 0;
}

const isKnit = (fabric: string) => KNIT_FABRICS.includes(fabric.trim().toLowerCase());

const colourList = (v: VisionResult) =>
  v.colors.map((c) => (c.hex ? `${c.name} (#${c.hex.replace(/^#/, '').toUpperCase()})` : c.name)).join(', ');

/** `masked`: only that part of the garment may change (masked editing, lib/ai/maskedConcept.ts). */
export function conceptPrompt(v: VisionResult, recipe: KbEntry, opts: { withPhoto: boolean; masked?: string }): string {
  const finished = recipe.result?.trim() || `${recipe.title}. ${recipe.body}`.trim();
  const fabric = v.fabric_guess.value || 'fabric';
  const colours = colourList(v);
  const details = printDetails(v);

  const type = v.garment_type || 'garment';
  const lines = [
    opts.masked
      ? `Change only the masked area of this garment (its ${opts.masked}) to show this small redesign: ${finished} Everything outside the masked area stays exactly as it is.`
      : opts.withPhoto
      ? `Edit the garment in the photo to show it after this redesign: ${finished}`
      : `A ${fabric} ${type} after this redesign: ${finished}`,
    `Keep it recognisably the same piece: the same ${fabric}${colours ? `, the same colours (${colours})` : ''} and the same fabric texture.`,
    // A remake is mostly the cloth it started with (owner, 2026-12-01: "most of the part, not all of the part").
    `It is remade from this ${fabric} ${type} and stays mostly the fabric already in this ${type}: it may be cut, ` +
      'shortened, cropped, taken in, split or re-shaped, but is never longer, wider, fuller or bigger than the original. ' +
      'Only small additions the redesign names (a patch, binding, trim or a narrow insert) may be another fabric.',
    isKnit(fabric)
      ? `Keep how the ${fabric} hangs and drapes: a soft, stretchy knit, so no stiff structure, sharp tailoring, collars or button plackets it does not already have.`
      : `Keep how the ${fabric} hangs and drapes: its own weight and body, no stiffer and no softer than it is.`,
  ];
  // A small redesign keeps the garment what it is (owner, 2026-12-01: jeans came back as a jacket). A recipe that
  // makes something else (a tote from a tee) says what it becomes in its own result line.
  if (!transforms(recipe)) {
    lines.push(`It is still ${/s$/i.test(type.trim()) ? 'a pair of ' : 'a '}${type}: a small redesign of this same garment. ` +
      'Do not turn it into a different kind of garment.');
  }
  if (details.length) {
    lines.push(
      `Keep the print exactly as ${opts.withPhoto ? 'it is in the photo' : 'described'}: ${details.join('; ')}. Same lettering, colours, size and position. ` +
      'Do not move, redraw, restyle or invent any graphic or text; where the redesign cuts through the print, simply trim it.',
    );
  } else {
    lines.push('Do not add any print, graphic or text.');
  }
  lines.push(
    'Show only the finished piece, flat and front-facing, as a clean product photo on a plain off-white background. ' +
    'No people, no mannequin, no hands, no added text or labels.',
  );
  return lines.join('\n');
}
