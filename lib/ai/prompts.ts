/**
 * The instructions and the final checks every AI job shares, whichever provider answers. Providers only
 * transport: same prompt in, same zod validation out, so dev (Gemini) and prod (OpenAI) follow one set of rules.
 */
import { z } from 'zod';
import { AiBadOutputError } from '@/lib/ai/errors';
import { parseVision, VisionParseError, type VisionResult } from '@/lib/ai/visionSchema';
import { NAMED_STYLES, GENERIC_TAGS, FIBRES, FABRICS } from '@/lib/domain/vocabulary';
import { knownSlotFor } from '@/lib/domain/slots';
import type { KbEntry, Garment, StyleProfile } from '@/lib/domain/types';

import { normalizeCareLabel, type CareLabel } from '@/lib/domain/careLabel';
export type { CareLabel } from '@/lib/domain/careLabel';
export type GuideBody = { steps: string[]; tools: string[]; historyRefs: string[] };

export const VISION_PROMPT = `You describe a single clothing item from a photo.
Rules:
- Describe observable features only: what you can literally see (shape, parts, colors, pattern, fabric appearance, visible construction).
- Do NOT make any claim about history, origin, culture, era, or brand. Do not mention stores or shopping.
- "image_quality": "blurry" if the garment is too out of focus to see its details, "too_dark" if it is too dark or underexposed to see them, otherwise "clear". Judge the garment, not the background.
- If no garment is visible, set "is_garment" to false.
- When garments are layered, describe only the outermost, most visible garment (its type, fabric, fibre and colours), not what shows underneath it.
- Padded outerwear sewn in puffy horizontal channels (a puffer or down jacket) has "garment_type" "puffer jacket" (or "puffer vest" without sleeves), fabric "quilted", and the tags "jacket" and "quilted"; use "coat" only for one that reaches the knee. It is not a trench coat, a blazer or a leather jacket.
- Use "coat" only for outerwear that reaches at least mid-thigh; a hip-length one is a "jacket".
- "tags": choose ONLY from this list, lowercase, written exactly as listed: ${[...NAMED_STYLES, ...GENERIC_TAGS].join(', ')}.
- Fabric and fibre are two different things. "fabric_guess" is how the cloth is made (its weave, knit or finish: denim, chambray, jersey, corduroy …). "fibre_guess" is what it is made of (cotton, wool, polyester …). A photo rarely proves the fibre: give your best guess with an honest confidence.
- "fabric_guess.value" and its "alternatives": choose ONLY from this list, lowercase, exactly as listed: ${FABRICS.join(', ')}.
- "fibre_guess.value" and its "alternatives": choose ONLY from this list, lowercase, exactly as listed: ${FIBRES.join(', ')}.
- "fabric_seen_as": if the fabric is clearly NOT on the fabric list, your own short lowercase name for it (no brand), and put the closest listed fabric in "fabric_guess"; otherwise an empty string.
- "named_styles": each "style" must be ONLY one of: ${NAMED_STYLES.join(', ')} (lowercase, exactly as listed), with a "confidence" from 0 to 1. Omit styles you do not see.
- "colors": every visible colour with a "#rrggbb" hex.
- "incomplete": true if part of the garment is missing from view: cut off by the photo's edge, hidden behind arms, hands or another garment, or chopped; otherwise false.
Return JSON with keys: is_garment (boolean), image_quality (clear|blurry|too_dark), garment_type (string), category (top|bottom|dress|outerwear|accessory|other), parts (object of part name to short description), pattern (string), colors ([{name, hex}]), fabric_guess ({value, confidence 0-1, alternatives[]}), fibre_guess ({value, confidence 0-1, alternatives[]}), fabric_seen_as (string), condition_notes (string), visible_techniques (string[]), tags (string[]), incomplete (boolean), named_styles ([{style, confidence}]).`;

export const CARE_PROMPT = `Read the care label in this photo. Return JSON {"is_label": boolean, "composition": [{"fibre": string, "percent": number|null}], "text": string}.
"is_label" is false if the photo is not a garment's care or content label (or nothing on it can be read); then "composition" is [].
"composition" lists every fibre the label states, in printed order, each with its percentage (null if none is printed). Write each fibre lowercase; when it is one of these, use exactly this name: ${FIBRES.join(', ')} (so spandex or lycra is "elastane", polyamide is "nylon"). Otherwise write the fibre as printed. Never guess a fibre the label does not state.
"text" is the label text exactly as printed.`;

/**
 * The guide is written ONLY from the entries given: the recipe, the verified history and, when there is a
 * reviewed one for this garment type, the garment entry's parts and construction notes.
 */
export function guidePrompt(v: VisionResult, recipe: KbEntry, history: KbEntry[], garment: KbEntry | null = null): string {
  const garmentLines = garment
    ? `
- You may use the garment entry's parts and construction notes to explain where to cut, unpick or sew.
Garment entry: ${JSON.stringify({ type: garment.garmentType, parts: garment.parts ?? [], construction: garment.construction ?? '' })}`
    : '';
  return `Write a short, friendly redesign guide for the garment below using ONLY the given entries.
Rules:
- Do not add any new facts beyond the entries provided.
- Use plain language. No sewing jargon: explain any technique in everyday words.
- Never mention stores, shopping, buying, or brands.
- "historyRefs" must list only ids of the history entries below that you actually used.${garmentLines}
Garment: ${JSON.stringify({ type: v.garment_type, pattern: v.pattern, fabric: v.fabric_guess.value, colors: v.colors })}
Recipe entry: ${JSON.stringify({ id: recipe.id, title: recipe.title, body: recipe.body, steps: recipe.steps, tools: recipe.tools })}
History entries: ${JSON.stringify(history.map((h) => ({ id: h.id, title: h.title, body: h.body })))}
Return JSON {"steps": string[], "tools": string[], "historyRefs": string[]}.`;
}

/**
 * What each occasion calls for (owner, 2026-12-01: "which dress goes for which event"). What it rules out is the same
 * as validateLooks enforces (lib/domain/outfits.ts tooCasualFor), so the stylist does not waste looks.
 */
const OCCASION_GUIDE: Record<string, string> = {
  everyday: 'relaxed and comfortable; anything wearable goes.',
  weekend: 'relaxed and casual; denim, tees, knits, sneakers and loungewear all suit it.',
  work: 'polished and neat: tailored trousers or skirts, shirts and blouses, blazers, knitwear, simple dresses. No hoodies, sweatshirts, joggers, leggings, shorts, sportswear or graphic tees.',
  evening: 'dressier: dresses, jumpsuits, satin, silk, velvet or lace, a sharp jacket, heels; dark jeans only with a dressy top. No hoodies, sweatshirts, joggers, leggings, shorts or sportswear.',
  event: 'the dressiest (a wedding, a party, a ceremony): dresses, jumpsuits, suits and tailoring, fine fabrics, heels or smart shoes. No jeans or denim, sneakers, tees, tank tops, hoodies, sweatshirts, joggers, shorts or sportswear.',
};

export function stylePrompt(closet: Garment[], profile: StyleProfile, occasion?: string): string {
  const occ = occasion && OCCASION_GUIDE[occasion] ? occasion : 'everyday';
  return `Suggest 3 outfits using ONLY garments from this closet, referencing them by id.
Rules:
- Each outfit uses 2 to 4 different garments.
- Each outfit must be wearable: a one-piece (dress or jumpsuit), or a bottom with a top or an outer layer over it.
  A one-piece alone is not an outfit here: add at least one more garment, such as an outer layer or shoes.
- At most one piece per slot (top, outer, bottom, one-piece, shoes). Never put a one-piece with a top or a bottom.
- Each garment's "slot" says where it is worn; "unknown" means the name does not say, so use it where it fits.
- The name and reason may only mention garments that are in that outfit.
- If any garment has "upcycled": true, every outfit must include at least one of them.
- Respect the style profile and avoid the listed colors.
- Never mention stores, shopping, buying, brands or links.
- Do NOT make any claim about history, origin, culture, era, decades, designers, or brands. Describe only colours, shapes, layering and the occasion.
Closet: ${JSON.stringify(closet.map((g) => ({
  id: g.id, name: g.name, category: g.category, slot: knownSlotFor(g.category, `${g.name} ${g.tags.join(' ')}`) ?? 'unknown',
  tags: g.tags, upcycled: g.isUpcycled,
})))}
Style profile: ${JSON.stringify(profile)}
Occasion: ${occ}: ${OCCASION_GUIDE[occ]}
Every outfit must suit this occasion. If the closet cannot make 3 that suit it, return fewer.
Return JSON {"looks": [{"name": string, "garmentIds": string[], "reason": string}]} where "reason" is one short sentence.`;
}

/** Parse a JSON answer; anything unreadable is the provider's bad output. */
export function jsonOrBad(text: string | null | undefined, what: string): unknown {
  try {
    return JSON.parse(text ?? '');
  } catch (cause) {
    throw new AiBadOutputError(`${what} output is not valid JSON`, { cause });
  }
}

export function finishVision(raw: unknown): VisionResult {
  try {
    return parseVision(raw);
  } catch (err) {
    if (err instanceof VisionParseError) throw new AiBadOutputError(err.message, { cause: err });
    throw err;
  }
}

export function finishCareLabel(raw: unknown): CareLabel {
  return normalizeCareLabel(raw);
}

const guideSchema = z.object({
  steps: z.array(z.string()).default([]),
  tools: z.array(z.string()).default([]),
  historyRefs: z.array(z.string()).default([]),
});

/** The guide as written, keeping only history refs that point at entries we actually gave it. */
export function finishGuide(raw: unknown, history: KbEntry[]): GuideBody {
  const parsed = guideSchema.safeParse(raw);
  if (!parsed.success) throw new AiBadOutputError('Guide output failed schema', { cause: parsed.error });
  const allowed = new Set(history.map((h) => h.id));
  return { ...parsed.data, historyRefs: parsed.data.historyRefs.filter((id) => allowed.has(id)) };
}
