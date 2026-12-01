import { knownSlotFor, type Slot } from '@/lib/domain/slots';
import type { Garment, Look } from '@/lib/domain/types';

export const MAX_LOOKS = 3;
export const MIN_ITEMS = 2;
export const MAX_ITEMS = 4;
const MAX_NAME = 60;
const MAX_REASON = 280;

/** Occasions the "Style me" select offers; anything else is refused (it goes into the prompt). */
export const OCCASIONS = ['everyday', 'work', 'weekend', 'evening', 'event'] as const;
export type Occasion = (typeof OCCASIONS)[number];
export const isOccasion = (v: unknown): v is Occasion => typeof v === 'string' && (OCCASIONS as readonly string[]).includes(v);

const URL_RE = /(https?:\/\/|www\.)\S*|\b[a-z0-9-]+\.(com|net|org|io|co|uk|shop|store)\b/i;
const SHOPPING_RE = /\b(buy|buys|buying|shop|shops|shopping|store|stores)\b/i;

/**
 * History, origin, culture or era claims. Looks are AI text with no Knowledge Base source, so any such
 * claim is invented (spec §2: every history claim needs a vetted source) and the Look is dropped.
 */
const HISTORY_RES = [
  /\b\d{2,4}s\b/, // 70s, 1970s
  /\b\d{1,2}(st|nd|rd|th)[- ]century\b/i,
  /\bcentur/i,
  /\borigin(s|ate[sd]?|ally)?\b/i,
  /\btradition/i,
  /\bheritage\b/i,
  /\bhistor(y|ic|ical|ically)\b/i,
  /\bcultur(e|al|ally)\b/i,
];

export function mentionsHistory(text: string): boolean {
  return HISTORY_RES.some((re) => re.test(text));
}

/** True if the text points anywhere outside the user's own closet (a URL or buying/shopping words). */
export function mentionsShopping(text: string): boolean {
  return URL_RE.test(text) || SHOPPING_RE.test(text);
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/** One Look, checked against the active closet; null if it breaks a rule. */
/**
 * Pieces clearly too casual for a dressier occasion (owner, 2026-12-01: "which dress goes for which event"). Only the
 * clear cases, so a small closet still gets looks: work and evening rule out loungewear, sportswear and shorts; an
 * event, the dressiest, also rules out jeans and denim, sneakers and plain tees. Everyday and weekend take anything.
 */
const LOUNGE = /\b(hoodies?|sweatshirts?|joggers?|sweat ?pants|track ?(suits?|pants)|leggings|shorts|flip-?flops|sliders?|crocs|gym|athletic|graphic)\b/i;
const CASUAL = /\b(jeans|denim|sneakers?|trainers?|t-?shirts?|tees?|tank|cargo)\b/i;
const TOO_CASUAL: Partial<Record<Occasion, RegExp[]>> = { work: [LOUNGE], evening: [LOUNGE], event: [LOUNGE, CASUAL] };

/** Whether this piece is clearly too casual for the occasion. */
export function tooCasualFor(occasion: string | undefined, g: Garment): boolean {
  const rules = isOccasion(occasion) ? TOO_CASUAL[occasion] : undefined;
  if (!rules) return false;
  const text = `${g.name} ${g.tags.join(' ')}`;
  return rules.some((re) => re.test(text));
}

function checkLook(raw: unknown, active: Map<string, Garment>, needUpcycled: boolean, occasion?: string): Look | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = clean(r.name, MAX_NAME);
  // The writer's prompt calls it "note"; Looks call it "reason".
  const reason = clean(r.reason ?? r.note, MAX_REASON);
  if (!name || !Array.isArray(r.garmentIds)) return null;
  if (!r.garmentIds.every((id) => typeof id === 'string')) return null;
  const garmentIds = [...new Set(r.garmentIds as string[])];
  // Unknown and transformed ids are both missing from the active map.
  if (!garmentIds.every((id) => active.has(id))) return null;
  if (garmentIds.length < MIN_ITEMS || garmentIds.length > MAX_ITEMS) return null;
  if (needUpcycled && !garmentIds.some((id) => active.get(id)!.isUpcycled)) return null;
  if (!wearable(garmentIds.map((id) => active.get(id)!))) return null;
  if (garmentIds.some((id) => tooCasualFor(occasion, active.get(id)!))) return null;
  if (namesMissingGarment(`${name} ${reason}`, garmentIds.map((id) => active.get(id)!))) return null;
  if (mentionsShopping(name) || mentionsShopping(reason)) return null;
  if (mentionsHistory(name) || mentionsHistory(reason)) return null;
  return { name, reason, garmentIds };
}

/** Garment words a look's name or reason may use, each with the words that mean the same piece. */
const GARMENT_WORDS: string[][] = [
  ['skirt'], ['dress', 'gown'], ['jumpsuit', 'playsuit', 'romper'], ['jeans', 'denims'], ['trousers', 'pants', 'chinos', 'slacks'],
  ['shorts'], ['coat', 'trench', 'parka'], ['jacket', 'bomber'], ['blazer'], ['cardigan'], ['hoodie', 'sweatshirt'],
  ['tee', 't-shirt', 'tshirt'], ['shirt', 'button-down'], ['blouse'], ['sweater', 'jumper', 'knit'], ['vest', 'gilet'], ['tank', 'camisole', 'cami'],
];
const word = (w: string) => new RegExp(`\\b${w.replace('-', '-?')}s?\\b`, 'i');

/**
 * Whether the text names a garment the look does not have (seen live 2026-12-01: "Simple Skirt" was a jumpsuit and a
 * coat). A word counts as present when any piece's name or tags use it or a word that means the same.
 */
export function namesMissingGarment(text: string, pieces: Garment[]): boolean {
  // "t-shirt" is a tee, not a "shirt" after a hyphen.
  const norm = (s: string) => s.replace(/\bt-?shirts?\b/gi, 'tee');
  const said = norm(text);
  const have = norm(pieces.map((g) => `${g.name} ${g.tags.join(' ')}`).join(' '));
  return GARMENT_WORDS.some((group) => group.some((w) => word(w).test(said)) && !group.some((w) => word(w).test(have)));
}

/**
 * An outfit someone can wear (owner, 2026-12-01): one piece per slot (accessories aside), a one-piece never with a
 * top or a bottom, and either a one-piece or a bottom with something on top. Pieces whose name and tags do not say
 * what they are are not judged, and then the look is not required to be complete.
 */
export function wearable(pieces: Garment[]): boolean {
  const slots = pieces.map((g) => knownSlotFor(g.category, `${g.name} ${g.tags.join(' ')}`));
  const count = (s: Slot) => slots.filter((x) => x === s).length;
  // One per place; a scarf and a necklace can share the neck; bags, watches and the like are not limited.
  for (const s of ['top', 'outer', 'bottom', 'one-piece', 'shoes', 'head', 'ears', 'waist'] as const) if (count(s) > 1) return false;
  if (count('neck') > 2) return false;
  const onePiece = count('one-piece') > 0, top = count('top') > 0, outer = count('outer') > 0, bottom = count('bottom') > 0;
  if (onePiece && (top || bottom)) return false;
  if (slots.some((s) => s === null)) return true;
  return onePiece || (bottom && (top || outer));
}

const activeMap = (closet: Garment[]) => new Map(closet.filter((g) => g.status === 'active').map((g) => [g.id, g]));

/**
 * Keeps the AI's Looks that use only active pieces from the closet, 2 to 4 of them, include an upcycled
 * piece when the closet has an active one, and never point to shopping or a URL or claim history. At most 3.
 */
export function validateLooks(raw: unknown, closet: Garment[], occasion?: string): Look[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (raw as { looks?: unknown }).looks : null;
  if (!Array.isArray(list)) return [];
  const active = activeMap(closet);
  const needUpcycled = [...active.values()].some((g) => g.isUpcycled);
  const out: Look[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const look = checkLook(item, active, needUpcycled, occasion);
    if (!look) continue;
    const key = [...look.garmentIds].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(look);
    if (out.length >= MAX_LOOKS) break;
  }
  return out;
}

/** A Look the user wants to keep: same id and text rules, but no upcycled rule (the closet may have changed). */
export function validateSavedLook(raw: unknown, closet: Garment[]): Look | null {
  return checkLook(raw, activeMap(closet), false);
}
