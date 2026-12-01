import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry, Confirmed, MatchResult } from '@/lib/domain/types';
import { GARMENT_TYPES, FABRICS, KNIT_FABRICS, HISTORY_PATTERNS } from '@/lib/domain/vocabulary';

export type { KbEntry, Confirmed, MatchResult };

const HISTORY_CONFIDENCE = 0.8;
const QUESTION_CONFIDENCE = 0.5;
const MAX_RECIPES = 4;

const lc = (s: string) => s.toLowerCase();
/** "T Shirt" / "t_shirt" -> "t-shirt": the vocabulary's spelling. */
const asTag = (s: string) => lc(s).trim().replace(/[\s_]+/g, '-');
const garmentTypes = new Set<string>(GARMENT_TYPES);
const fabrics = new Set<string>(FABRICS);
/** Knitted cloth stretches and drapes alike: a recipe written for one knit works on the others. */
const KNITS = new Set(KNIT_FABRICS);
const fabricFamily = (f: string) => (KNITS.has(f) ? 'knit' : f);

/**
 * Materials that need their own techniques (owner, 2026-12-01: a puffer was offered a wool-coat and a leather
 * recipe): leather and suede are cut and finished alike, and quilted (padded) cloth leaks its filling when cut.
 */
const SPECIAL: Record<string, string> = { leather: 'leather', suede: 'leather', quilted: 'quilted' };
const specialOf = (words: string[]) => new Set(words.map(lc).flatMap((w) => (SPECIAL[w] ? [SPECIAL[w]] : [])));

/** How a recipe's result line names each garment type (and the accessories a garment can become). */
const TYPE_WORDS: [string, RegExp][] = [
  ['t-shirt', /\b(t-?shirts?|tees?)\b/i], ['button-down', /\bbutton-(down|up)s?\b/i], ['shirt', /\bshirts?\b/i],
  ['blouse', /\bblouses?\b/i], ['sweater', /\b(sweaters?|jumpers?)\b/i], ['cardigan', /\bcardigans?\b/i],
  ['hoodie', /\bhoodies?\b/i], ['tank-top', /\b(tank tops?|tanks?|camisoles?)\b/i], ['jacket', /\bjackets?\b/i],
  ['blazer', /\bblazers?\b/i], ['coat', /\bcoats?\b/i], ['vest', /\b(vests?|gilets?)\b/i], ['dress', /\bdress(es)?\b/i],
  ['skirt', /\bskirts?\b/i], ['jeans', /\bjeans\b/i], ['pants', /\b(trousers|pants)\b/i], ['shorts', /\bshorts\b/i],
  ['jumpsuit', /\b(jumpsuits?|playsuits?|overalls)\b/i], ['scarf', /\bscar(f|ves)\b/i], ['bag', /\b(bags?|totes?)\b/i],
  ['belt', /\bbelts?\b/i], ['hat', /\b(hats?|beanies?)\b/i],
];
/** Close relatives that a recipe can treat as the same garment. */
const FAMILY: Record<string, string> = {
  shirt: 'shirt', 'button-down': 'shirt', blouse: 'shirt', 't-shirt': 'tee', 'tank-top': 'tee',
  jeans: 'trousers', pants: 'trousers', sweater: 'knit', cardigan: 'knit', jacket: 'jacket', blazer: 'jacket', coat: 'coat',
};
const familyOf = (t: string) => FAMILY[t] ?? t;

/** The garment types a result line names ("The same denim jacket…" -> jacket). */
function namedTypes(result: string | undefined): string[] {
  if (!result) return [];
  // "t-shirt" is a tee, not a separate "shirt".
  const text = result.replace(/\bt-?shirts?\b/gi, 'tee');
  return TYPE_WORDS.filter(([, re]) => re.test(text)).map(([t]) => t);
}

/**
 * Whether a recipe turns the garment into something else (a skirt from jeans, a tote from a tee) rather than redesigning
 * it: its result names a garment that is none of the garments it is made from.
 */
export function transforms(recipe: KbEntry): boolean {
  const from = new Set((recipe.garmentTypes ?? []).map((t) => familyOf(asTag(t))));
  return namedTypes(recipe.result).some((t) => !from.has(familyOf(t)));
}

/**
 * Whether a recipe can be made from this garment. Its garment types (or, when it lists none, the garment types in
 * its tags) must include the scanned type, and the fabrics it is written for (fabric tags, e.g. denim) must include
 * the garment's fabric, knits counting as one family. A recipe that names neither fits anything it shares tags with.
 */
function fits(recipe: KbEntry, scanTypes: Set<string>, fabric: string, fibre = ''): boolean {
  // Its result line describes one of the garments it is made from ("The same denim jacket…"): only that garment, or
  // a close relative, gets it (owner, 2026-12-01: jeans came back from the Concept as a jacket).
  const sources = new Set((recipe.garmentTypes ?? []).map(asTag));
  const describes = namedTypes(recipe.result).filter((t) => sources.has(t)).map(familyOf);
  const scanFamilies = new Set([...scanTypes].map(familyOf));
  if (describes.length && scanFamilies.size && !describes.some((f) => scanFamilies.has(f))) return false;
  // A recipe written for leather, suede or quilted cloth goes only to garments of it, and those garments get only
  // recipes written for them.
  const wants = specialOf(recipe.tags);
  const has = specialOf([fabric, fibre]);
  if (wants.size && ![...wants].some((m) => has.has(m))) return false;
  if (has.size && ![...has].some((m) => wants.has(m))) return false;
  const types = (recipe.garmentTypes?.length ? recipe.garmentTypes : recipe.tags).map(asTag).filter((t) => garmentTypes.has(t));
  // A scan whose type is not in the vocabulary ("top") cannot be checked by type, so only its fabric decides.
  if (types.length && scanTypes.size && !types.some((t) => scanTypes.has(t))) return false;
  const needs = recipe.tags.map(lc).filter((t) => fabrics.has(t)).map(fabricFamily);
  // Only a known fabric word decides: an old scan may hold a fibre ("cotton") here, which says nothing about weave.
  if (needs.length && fabrics.has(lc(fabric)) && !needs.includes(fabricFamily(lc(fabric)))) return false;
  return true;
}

/**
 * The garment's main type in the vocabulary: its (corrected) garment type, else that type's last word ("puffer
 * jacket" -> jacket), else the first garment-type tag the scan carries. Null when none is a vocabulary type.
 */
function mainType(garmentType: string, tags: string[]): string | null {
  const t = asTag(garmentType);
  if (garmentTypes.has(t)) return t;
  const last = t.split('-').pop() ?? '';
  if (garmentTypes.has(last)) return last;
  return tags.map(asTag).find((x) => garmentTypes.has(x)) ?? null;
}

/**
 * The reviewed garment-knowledge entry for the garment's main type, and only that type: a hooded puffer jacket also
 * tagged "hoodie" must never show the hoodie's history when the jacket has no entry (seen live 2026-12-01).
 */
function garmentNoteFor(entries: KbEntry[], garmentType: string, tags: string[]): KbEntry | null {
  const type = mainType(garmentType, tags);
  if (!type) return null;
  return entries.find((e) => e.kind === 'garment' && e.garmentType && asTag(e.garmentType) === type) ?? null;
}

/** Stable ranking by overlap with `scanTags`; zero overlap excluded. */
function rank(entries: KbEntry[], scanTags: Set<string>): KbEntry[] {
  return entries
    .map((e, i) => ({ e, i, n: [...new Set(e.tags.map(lc))].filter((t) => scanTags.has(t)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.e);
}

export function matchEntries(v: VisionResult, c: Confirmed, entries: KbEntry[]): MatchResult {
  const empty: MatchResult = { history: [], recipes: [], fabricNotes: [], garmentNote: null, freeRecipeId: null, styleQuestions: [] };
  if (v.category === 'accessory') return empty;

  const reviewed = entries.filter((e) => e.status === 'reviewed');
  // Old scans held fibre or fabric in this one word; it stays a tag either way.
  const fabric = c.fabric ?? v.fabric_guess.value;
  const fibre = c.fibre ?? v.fibre_guess?.value ?? '';
  const garmentType = c.garmentType ?? v.garment_type;
  const scanTags = new Set([...v.tags, fabric, fibre, garmentType].filter(Boolean).map(lc));

  const rejected = new Set((c.rejectedStyles ?? []).map(lc));
  const confirmed = new Set(c.namedStyles.map(lc));
  const qualifying = new Set<string>(confirmed);
  const styleQuestions: MatchResult['styleQuestions'] = [];
  for (const s of v.named_styles) {
    const name = lc(s.style);
    if (rejected.has(name)) continue;
    if (s.confidence >= HISTORY_CONFIDENCE) qualifying.add(name);
    else if (s.confidence >= QUESTION_CONFIDENCE && !confirmed.has(name)) {
      styleQuestions.push({ style: s.style, confidence: s.confidence });
    }
  }
  for (const r of rejected) qualifying.delete(r);

  const history = rank(reviewed.filter((e) => e.kind === 'history'), qualifying);
  // A history pattern (polka dots, florals, animal print) is a tag the scan reads directly: its row shows when the
  // scan carries it. Matched on the row's own subject only, so a Named Style row never matches through a tag.
  const patterns = new Set(v.tags.map(lc).filter((t) => (HISTORY_PATTERNS as readonly string[]).includes(t)));
  for (const e of reviewed) {
    if (e.kind === 'history' && e.namedStyle && patterns.has(lc(e.namedStyle)) && !history.includes(e)) history.push(e);
  }
  // Free Recipe (§6.6 rule 5): best-matching beginner from the FULL ranked list, else the best of any level.
  const scanTypes = new Set([asTag(garmentType), ...v.tags.map(asTag)].filter((t) => garmentTypes.has(t)));
  const fitting = rank(reviewed.filter((e) => e.kind === 'redesign' && fits(e, scanTypes, fabric, fibre)), scanTags);
  // Small redesigns of the same garment first, then ones that turn it into something else (owner, 2026-12-01:
  // "don't completely change the garments, do some little redesigns"). Order within each group is kept.
  const ranked = [...fitting.filter((r) => !transforms(r)), ...fitting.filter((r) => transforms(r))];
  const free = ranked.find((r) => r.difficulty === 'beginner') ?? ranked[0];
  const recipes = ranked.slice(0, MAX_RECIPES);
  // A beginner ranked below the cap is swapped in as the last shown Recipe so the free one is always shown.
  if (free && !recipes.includes(free)) recipes[recipes.length - 1] = free;
  const fabricNotes = rank(reviewed.filter((e) => e.kind === 'fabric'), scanTags);
  const garmentNote = garmentNoteFor(reviewed, garmentType, v.tags);

  return { history, recipes, fabricNotes, garmentNote, freeRecipeId: free?.id ?? null, styleQuestions };
}
