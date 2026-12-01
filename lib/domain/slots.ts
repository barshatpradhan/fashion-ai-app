/** Normalised 0-1 box in a figure's frame. (Also defined by the avatar plan's Task 1.) */
export type Box = { x: number; y: number; w: number; h: number };

/**
 * Where a piece is worn. Accessories each have their own place (owner, 2026-12-01: a boot was drawn on the head
 * when every accessory shared one spot); "accessory" is one the words do not place, shown beside the hand.
 */
export type Slot =
  | 'top' | 'outer' | 'bottom' | 'one-piece' | 'shoes'
  | 'head' | 'ears' | 'neck' | 'waist' | 'hand' | 'accessory';
export type Dot = { x: number; y: number };

/**
 * Where each slot sits on a front-facing figure (x across, y down, as shares of a 1:2 frame). Bands from the top
 * (owner, 2026-12-01: room for earrings and a scarf, and a long skirt must not run into the shoes): head 0-0.08,
 * ears beside it, neck 0.1-0.18, top and outer layer from 0.18, waist, bottom to 0.86, shoes 0.87-0.99. A
 * bag or watch stands to the right at hand height, an unplaced accessory to the left.
 */
export const SLOT_BOX: Record<Slot, Box> = {
  head: { x: 0.37, y: 0.0, w: 0.26, h: 0.08 },
  ears: { x: 0.24, y: 0.04, w: 0.52, h: 0.07 },
  neck: { x: 0.35, y: 0.1, w: 0.3, h: 0.08 },
  top: { x: 0.28, y: 0.18, w: 0.44, h: 0.29 },
  outer: { x: 0.2, y: 0.18, w: 0.6, h: 0.34 },
  waist: { x: 0.3, y: 0.46, w: 0.4, h: 0.05 },
  bottom: { x: 0.3, y: 0.48, w: 0.4, h: 0.38 },
  'one-piece': { x: 0.26, y: 0.18, w: 0.48, h: 0.68 },
  shoes: { x: 0.24, y: 0.87, w: 0.52, h: 0.12 },
  hand: { x: 0.74, y: 0.4, w: 0.25, h: 0.2 },
  accessory: { x: 0.01, y: 0.4, w: 0.25, h: 0.18 },
};

const RULES: [Slot, RegExp][] = [
  ['one-piece', /\b(dress|jumpsuit|romper|gown|overalls?|playsuit)\b/i],
  ['outer', /\b(jacket|coat|blazer|cardigan|parka|trench|vest|gilet|hoodie|bomber)\b/i],
  ['bottom', /\b(trousers?|pants|jeans|skirt|shorts|leggings|chinos|culottes)\b/i],
  ['shoes', /\b(shoes?|sneakers?|boots?|sandals?|loafers?|heels?|flats|trainers?|mules?)\b/i],
];

/** Accessories by what they are, first match wins (earrings before rings, so "earrings" is not a hand piece). */
const ACCESSORY_RULES: [Slot, RegExp][] = [
  ['shoes', /\b(shoes?|sneakers?|boots?|sandals?|loafers?|heels?|flats|trainers?|mules?|slippers?)\b/i],
  ['ears', /\b(earrings?|hoops?|studs?|ear ?cuffs?)\b/i],
  ['head', /\b(hats?|caps?|beanies?|berets?|headbands?|hair ?clips?|sunglasses|glasses)\b/i],
  ['neck', /\b(scarf|scarves|necklaces?|chokers?|pendants?|ties?|bandanas?)\b/i],
  ['waist', /\b(belts?)\b/i],
  ['hand', /\b(bags?|handbags?|totes?|clutch(es)?|purses?|backpacks?|bracelets?|bangles?|watch(es)?|rings?|gloves?)\b/i],
];

/** Words that mean a top; anything else unnamed is a piece we cannot place. */
const TOP = /\b(t-?shirt|tee|shirt|button-down|blouse|top|tank|tank-top|camisole|cami|sweater|jumper|sweatshirt|polo|bodysuit|knit)\b/i;

/** The slot a piece fills, read from its name and tags; null when they do not say (e.g. "New piece"). */
export function knownSlotFor(category: 'clothing' | 'accessory', text: string): Slot | null {
  if (category === 'accessory') {
    for (const [slot, re] of ACCESSORY_RULES) if (re.test(text)) return slot;
    return 'accessory';
  }
  for (const [slot, re] of RULES) if (re.test(text)) return slot;
  return TOP.test(text) ? 'top' : null;
}

/** Where a piece is drawn on the figure: its known slot, else the top. */
export function slotFor(category: 'clothing' | 'accessory', text: string): Slot {
  return knownSlotFor(category, text) ?? 'top';
}

export function lookKey(garmentIds: string[]): string {
  return [...garmentIds].sort().join(',');
}

export function dollLayout(pieces: { id: string; slot: Slot }[]): Record<string, Box> {
  const seen: Partial<Record<Slot, number>> = {};
  const out: Record<string, Box> = {};
  for (const p of pieces) {
    const n = seen[p.slot] ?? 0;
    seen[p.slot] = n + 1;
    const b = SLOT_BOX[p.slot];
    out[p.id] = { ...b, x: b.x + n * 0.08 };
  }
  return out;
}

const clamp = (v: number) => Math.min(0.96, Math.max(0.04, v));

export function resolveDots(
  pieces: { id: string; slot: Slot }[],
  located: Record<string, Box> | null,
): Record<string, Dot> {
  const layout = dollLayout(pieces);
  const out: Record<string, Dot> = {};
  for (const p of pieces) {
    const b = (located && located[p.id]) || layout[p.id];
    out[p.id] = { x: clamp(b.x + b.w / 2), y: clamp(b.y + b.h / 2) };
  }
  return out;
}

const MIN_GAP = 0.12;
/** Distance in figure pixels' proportion: the figure is twice as tall as wide, so x counts half. */
const gap = (a: Dot, b: Dot) => Math.hypot((a.x - b.x) * 0.5, a.y - b.y);
const STEPS: [number, number][] = [
  [0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [0, -2], [2, 0], [-2, 0], [2, 2], [-2, 2],
];

/** Nudges each dot (in the given order) until it is clear of the earlier ones, within 0.04-0.96. */
export function separateDots(order: string[], dots: Record<string, Dot>): Record<string, Dot> {
  const out: Record<string, Dot> = {};
  const placed: Dot[] = [];
  for (const id of order) {
    const d = dots[id];
    if (!d) continue;
    let best = d;
    for (const [sx, sy] of STEPS) {
      const c = { x: clamp(d.x + sx * 0.24), y: clamp(d.y + sy * MIN_GAP) };
      if (placed.every((p) => gap(p, c) >= MIN_GAP)) { best = c; break; }
    }
    out[id] = best;
    placed.push(best);
  }
  return out;
}
