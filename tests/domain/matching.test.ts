import { describe, it, expect } from 'vitest';
import { matchEntries } from '@/lib/domain/matching';
import type { KbEntry, Confirmed } from '@/lib/domain/types';
import type { VisionResult } from '@/lib/ai/visionSchema';

const vision = (over: Partial<VisionResult> = {}): VisionResult => ({
  is_garment: true,
  garment_type: 'shirt',
  category: 'top',
  parts: {},
  pattern: 'stripes',
  colors: [],
  fabric_guess: { value: 'cotton', confidence: 0.8, alternatives: [] },
  condition_notes: '',
  visible_techniques: [],
  tags: ['stripes'],
  named_styles: [],
  ...over,
});
const none: Confirmed = { namedStyles: [] };
const entry = (o: Partial<KbEntry> & { id: string }): KbEntry => ({
  kind: 'redesign', title: o.id, body: '', tags: [], status: 'reviewed', ...o,
});
const hist = entry({ id: 'h-breton', kind: 'history', tags: ['breton-stripe'] });

describe('matchEntries history guard', () => {
  it('no named style -> no history', () => {
    expect(matchEntries(vision(), none, [hist]).history).toEqual([]);
  });
  it('confidence 0.85 -> history', () => {
    const v = vision({ named_styles: [{ style: 'breton-stripe', confidence: 0.85 }] });
    expect(matchEntries(v, none, [hist]).history).toEqual([hist]);
  });
  it('confidence 0.6 -> question, no history', () => {
    const v = vision({ named_styles: [{ style: 'breton-stripe', confidence: 0.6 }] });
    const r = matchEntries(v, none, [hist]);
    expect(r.history).toEqual([]);
    expect(r.styleQuestions).toEqual([{ style: 'breton-stripe', confidence: 0.6 }]);
  });
  it('0.6 plus confirmed -> history, not asked', () => {
    const v = vision({ named_styles: [{ style: 'breton-stripe', confidence: 0.6 }] });
    const r = matchEntries(v, { namedStyles: ['breton-stripe'] }, [hist]);
    expect(r.history).toEqual([hist]);
    expect(r.styleQuestions).toEqual([]);
  });
  it('rejected style never produces history or questions', () => {
    const hi = vision({ named_styles: [{ style: 'breton-stripe', confidence: 0.9 }] });
    const lo = vision({ named_styles: [{ style: 'breton-stripe', confidence: 0.6 }] });
    const c: Confirmed = { namedStyles: [], rejectedStyles: ['breton-stripe'] };
    expect(matchEntries(hi, c, [hist]).history).toEqual([]);
    expect(matchEntries(lo, c, [hist]).styleQuestions).toEqual([]);
  });
  it('history never matches via generic tags', () => {
    const h = entry({ id: 'h2', kind: 'history', tags: ['stripes', 'shirt', 'breton-stripe'] });
    expect(matchEntries(vision(), none, [h]).history).toEqual([]);
  });
  it('draft entries never appear', () => {
    const v = vision({ named_styles: [{ style: 'breton-stripe', confidence: 0.9 }] });
    const d = { ...hist, status: 'draft' as const };
    const r = matchEntries(v, none, [d, entry({ id: 'r', tags: ['shirt'], status: 'draft' })]);
    expect(r.history).toEqual([]);
    expect(r.recipes).toEqual([]);
  });
});

describe('matchEntries recipes', () => {
  const adv = entry({ id: 'adv', difficulty: 'advanced', tags: ['shirt', 'cotton', 'stripes'] });
  const beg = entry({ id: 'beg', difficulty: 'beginner', tags: ['shirt', 'cotton'] });
  const mid = entry({ id: 'mid', difficulty: 'intermediate', tags: ['shirt'] });
  it('free recipe is the beginner one', () => {
    const r = matchEntries(vision(), none, [mid, beg, adv]);
    expect(r.recipes.map((x) => x.id)).toEqual(['adv', 'beg', 'mid']);
    expect(r.freeRecipeId).toBe('beg');
  });
  it('no beginner -> top ranked is free', () => {
    expect(matchEntries(vision(), none, [mid, adv]).freeRecipeId).toBe('adv');
  });
  it('no recipes -> null', () => {
    expect(matchEntries(vision(), none, []).freeRecipeId).toBeNull();
  });
  it('a beginner ranked 5th+ is still free and swapped in as the 4th recipe', () => {
    const four = Array.from({ length: 4 }, (_, i) => entry({ id: `a${i}`, difficulty: 'advanced', tags: ['shirt', 'cotton'] }));
    const lowBeg = entry({ id: 'low-beg', difficulty: 'beginner', tags: ['shirt'] });
    const r = matchEntries(vision(), none, [...four, lowBeg]);
    expect(r.freeRecipeId).toBe('low-beg');
    expect(r.recipes.map((x) => x.id)).toEqual(['a0', 'a1', 'a2', 'low-beg']);
  });
  it('caps at 4', () => {
    const six = Array.from({ length: 6 }, (_, i) => entry({ id: `r${i}`, tags: ['shirt'] }));
    expect(matchEntries(vision(), none, six).recipes).toHaveLength(4);
  });
  it('ties keep input order, zero overlap excluded, case-insensitive', () => {
    const a = entry({ id: 'a', tags: ['Shirt'] });
    const b = entry({ id: 'b', tags: ['shirt'] });
    const z = entry({ id: 'z', tags: ['skirt'] });
    expect(matchEntries(vision(), none, [a, z, b]).recipes.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('matchEntries fabric notes and accessories', () => {
  const cotton = entry({ id: 'f-cotton', kind: 'fabric', tags: ['cotton'] });
  const linen = entry({ id: 'f-linen', kind: 'fabric', tags: ['linen'] });
  it('c.fabric override changes fabric notes', () => {
    expect(matchEntries(vision({ tags: [] }), none, [cotton, linen]).fabricNotes).toEqual([cotton]);
    expect(matchEntries(vision({ tags: [] }), { namedStyles: [], fabric: 'linen' }, [cotton, linen]).fabricNotes).toEqual([linen]);
  });
  it('accessories return empty lists', () => {
    const v = vision({ category: 'accessory', named_styles: [{ style: 'breton-stripe', confidence: 0.9 }] });
    const r = matchEntries(v, none, [hist, cotton, entry({ id: 'r', tags: ['shirt'] })]);
    expect(r).toEqual({ history: [], recipes: [], fabricNotes: [], garmentNote: null, freeRecipeId: null, styleQuestions: [] });
  });
});

describe('matchEntries: fabric and fibre tags', () => {
  const fibreNote = entry({ id: 'f-wool', kind: 'fabric', tags: ['wool'] });
  const fabricNote = entry({ id: 'f-chambray', kind: 'fabric', tags: ['chambray'] });
  const newScan = vision({ fabric_guess: { value: 'chambray', confidence: 0.8, alternatives: [] }, fibre_guess: { value: 'wool', confidence: 0.5, alternatives: [] } });

  it('both the fabric and the vision fibre are scan tags', () => {
    expect(matchEntries(newScan, none, [fibreNote, fabricNote]).fabricNotes.map((e) => e.id).sort()).toEqual(['f-chambray', 'f-wool']);
  });
  it('a confirmed fibre (user or label) replaces the vision fibre', () => {
    const r = matchEntries(newScan, { namedStyles: [], fibre: 'linen' }, [fibreNote, entry({ id: 'f-linen', kind: 'fabric', tags: ['linen'] })]);
    expect(r.fabricNotes.map((e) => e.id)).toEqual(['f-linen']);
  });
  it('an old scan (no fibre_guess) matches exactly as before: its one word is a tag', () => {
    const cottonNote = entry({ id: 'f-cotton', kind: 'fabric', tags: ['cotton'] });
    expect(matchEntries(vision(), none, [cottonNote]).fabricNotes).toEqual([cottonNote]);
  });
});

// Regression (owner's guide, 2026-12-01): a jersey halter jumpsuit was offered "No-sew T-shirt tote" (shared tag
// "jersey") and "Denim jacket to vest" (shared tag "sleeveless"), and its Concept came back as a denim vest. A recipe
// now has to fit the garment it is shown for: its garment type, and the fabric it is written for.
describe('matchEntries: a recipe must fit the garment', () => {
  const jumpsuit = vision({
    garment_type: 'jumpsuit', fabric_guess: { value: 'jersey', confidence: 0.8, alternatives: [] },
    pattern: 'solid', tags: ['jumpsuit', 'jersey', 'sleeveless'],
  });
  const tote = entry({ id: 'tote', difficulty: 'beginner', tags: ['t-shirt', 'cotton', 'jersey', 'bag'] });
  const denimVest = entry({ id: 'denim-vest', tags: ['jacket', 'denim', 'vest', 'sleeveless'] });
  const jumpsuitCrop = entry({ id: 'jumpsuit-crop', tags: ['jumpsuit', 'sleeveless'], garmentTypes: ['jumpsuit'] });

  it('only recipes for the scanned garment type are offered', () => {
    expect(matchEntries(jumpsuit, none, [tote, denimVest, jumpsuitCrop]).recipes.map((r) => r.id)).toEqual(['jumpsuit-crop']);
  });

  it('a recipe without garment_types falls back to the garment types in its tags', () => {
    const tshirt = vision({ garment_type: 't-shirt', fabric_guess: { value: 'jersey', confidence: 0.8, alternatives: [] }, tags: ['t-shirt'] });
    expect(matchEntries(tshirt, none, [tote, denimVest]).recipes.map((r) => r.id)).toEqual(['tote']);
  });

  it('a recipe written for a fabric needs that fabric (a denim recipe is not offered for a twill jacket)', () => {
    const twillJacket = vision({ garment_type: 'jacket', fabric_guess: { value: 'twill', confidence: 0.8, alternatives: [] }, tags: ['jacket', 'sleeveless'] });
    expect(matchEntries(twillJacket, none, [denimVest]).recipes).toEqual([]);
    const denimJacket = vision({ garment_type: 'jacket', fabric_guess: { value: 'denim', confidence: 0.8, alternatives: [] }, tags: ['jacket'] });
    expect(matchEntries(denimJacket, none, [denimVest]).recipes.map((r) => r.id)).toEqual(['denim-vest']);
  });

  it('knits count as one family: a jersey recipe fits a rib-knit piece', () => {
    const ribTee = vision({ garment_type: 't-shirt', fabric_guess: { value: 'rib knit', confidence: 0.8, alternatives: [] }, tags: ['t-shirt'] });
    expect(matchEntries(ribTee, none, [tote]).recipes.map((r) => r.id)).toEqual(['tote']);
  });

  it('the fabric the user confirmed decides, not the first guess', () => {
    const guessedDenim = vision({ garment_type: 'jacket', fabric_guess: { value: 'denim', confidence: 0.6, alternatives: [] }, tags: ['jacket'] });
    expect(matchEntries(guessedDenim, { namedStyles: [], fabric: 'twill' }, [denimVest]).recipes).toEqual([]);
  });

  it('a recipe that names no garment type or fabric still ranks by shared tags', () => {
    const anyTop = entry({ id: 'any', tags: ['sleeveless'] });
    expect(matchEntries(jumpsuit, none, [anyTop]).recipes.map((r) => r.id)).toEqual(['any']);
  });

  it('an old scan holding a fibre in its fabric word keeps its fabric recipes (a fibre says nothing about weave)', () => {
    const oldScan = vision({ garment_type: 'jacket', fabric_guess: { value: 'cotton', confidence: 0.8, alternatives: [] }, tags: ['jacket'] });
    expect(matchEntries(oldScan, none, [denimVest]).recipes.map((r) => r.id)).toEqual(['denim-vest']);
  });

  it('a garment type outside the vocabulary ("top") is not filtered by type, only by fabric', () => {
    const top = vision({ garment_type: 'top', tags: ['stripes'] });
    const knotted = entry({ id: 'knotted', tags: ['shirt', 'stripes'], garmentTypes: ['shirt'] });
    expect(matchEntries(top, none, [knotted]).recipes.map((r) => r.id)).toEqual(['knotted']);
  });
});

// Owner, 2026-12-01: polka dots, florals and animal print get a sourced history too. They are plain pattern tags, not
// Named Styles: their history shows when the scan sees the pattern (a history row whose named_style is a pattern).
describe('matchEntries: pattern history', () => {
  const dots = entry({ id: 'h-dots', kind: 'history', tags: ['polka-dot'], namedStyle: 'polka-dot' });
  it('shows when the scan carries the pattern tag', () => {
    expect(matchEntries(vision({ tags: ['polka-dot'] }), none, [dots]).history.map((h) => h.id)).toEqual(['h-dots']);
  });
  it('not without it', () => {
    expect(matchEntries(vision({ tags: ['stripes'] }), none, [dots]).history).toEqual([]);
  });
  it('a Named Style row still never matches through a generic tag', () => {
    const breton = entry({ id: 'h-breton', kind: 'history', tags: ['breton-stripe'], namedStyle: 'breton-stripe' });
    expect(matchEntries(vision({ tags: ['stripes'] }), none, [breton]).history).toEqual([]);
  });
});

// Owner's screenshots (2026-12-01): a puffer jacket was offered "Long coat into a hip-length jacket" and "Leather
// jacket into a vest". Leather, suede and quilted (padded) cloth each need their own techniques: a recipe written
// for one goes only to garments of it, and a garment of one gets only recipes written for it.
describe('matchEntries: materials that need their own techniques', () => {
  const puffer = vision({ garment_type: 'puffer jacket', fabric_guess: { value: 'quilted', confidence: 0.8, alternatives: [] },
    fibre_guess: { value: 'polyester', confidence: 0.6, alternatives: [] }, tags: ['jacket', 'quilted'] });
  const woolCoatShorten = entry({ id: 'shorten-coat', tags: ['coat', 'wool'], garmentTypes: ['coat', 'jacket'] });
  const leatherVest = entry({ id: 'leather-vest', tags: ['jacket', 'leather', 'vest'], garmentTypes: ['jacket'] });
  const pufferVest = entry({ id: 'puffer-vest', tags: ['jacket', 'quilted', 'vest'], garmentTypes: ['jacket', 'coat'] });

  it('a puffer only gets recipes written for quilted cloth', () => {
    expect(matchEntries(puffer, none, [woolCoatShorten, leatherVest, pufferVest]).recipes.map((r) => r.id)).toEqual(['puffer-vest']);
  });

  it('a leather recipe only goes to leather (fibre) or suede', () => {
    const denim = vision({ garment_type: 'jacket', fabric_guess: { value: 'denim', confidence: 0.9, alternatives: [] }, tags: ['jacket'] });
    expect(matchEntries(denim, none, [leatherVest]).recipes).toEqual([]);
    const leather = vision({ garment_type: 'jacket', fabric_guess: { value: 'twill', confidence: 0.3, alternatives: [] },
      fibre_guess: { value: 'leather', confidence: 0.9, alternatives: [] }, tags: ['jacket', 'leather'] });
    expect(matchEntries(leather, none, [leatherVest, woolCoatShorten]).recipes.map((r) => r.id)).toEqual(['leather-vest']);
  });

  it('a confirmed fibre decides too', () => {
    const jacket = vision({ garment_type: 'jacket', fabric_guess: { value: 'twill', confidence: 0.5, alternatives: [] }, tags: ['jacket'] });
    expect(matchEntries(jacket, { namedStyles: [], fibre: 'leather' }, [leatherVest]).recipes.map((r) => r.id)).toEqual(['leather-vest']);
  });
});

// Seen live (2026-12-01): a hooded puffer jacket, tagged "jacket" and "hoodie", showed the hoodie's history because
// the jacket entry was not reviewed and the lookup fell through to the next tag. The garment's main type decides:
// its garment type, else that type's last word ("puffer jacket" -> jacket), else its first garment tag.
describe('matchEntries: the garment note is the main type only', () => {
  const note = (type: string) => entry({ id: `g-${type}`, kind: 'garment', tags: [type], garmentType: type });
  const puffer = vision({ garment_type: 'puffer jacket', tags: ['jacket', 'quilted', 'hoodie'] });

  it('"puffer jacket" is a jacket: never the hoodie entry, even when the jacket entry is missing', () => {
    expect(matchEntries(puffer, none, [note('hoodie')]).garmentNote).toBeNull();
    expect(matchEntries(puffer, none, [note('hoodie'), note('jacket')]).garmentNote?.id).toBe('g-jacket');
  });

  it('a type outside the vocabulary with no matching last word uses the first garment tag', () => {
    const v = vision({ garment_type: 'kaftan', tags: ['dress', 'shirt'] });
    expect(matchEntries(v, none, [note('shirt'), note('dress')]).garmentNote?.id).toBe('g-dress');
  });
});

// Owner's screenshots (2026-12-01): jeans were offered "Sashiko-mended denim jacket" (listed for jacket|jeans|pants,
// but its result line says "The same denim jacket") and the Concept turned the jeans into a jacket. And: "don't
// completely change the garments, do some little redesigns".
describe('matchEntries: the redesign keeps the garment', () => {
  const jeans = vision({ garment_type: 'jeans', fabric_guess: { value: 'denim', confidence: 0.9, alternatives: [] }, tags: ['jeans', 'denim'] });
  const sashiko = entry({ id: 'sashiko', tags: ['jacket', 'denim', 'jeans', 'pants'], garmentTypes: ['jacket', 'jeans', 'pants'],
    result: 'The same denim jacket, whole and unchanged in shape, with square patches at the elbows.' });
  const kneePatch = entry({ id: 'knee', difficulty: 'beginner', tags: ['jeans', 'denim'], garmentTypes: ['jeans', 'pants'],
    result: 'The same jeans, unchanged in shape, with a patch behind the knee.' });
  const toSkirt = entry({ id: 'skirt', difficulty: 'beginner', tags: ['jeans', 'denim', 'skirt'], garmentTypes: ['jeans'],
    result: 'A knee-length denim skirt made from the jeans.' });
  const taper = entry({ id: 'taper', tags: ['jeans'], garmentTypes: ['pants', 'jeans'], result: 'The same trousers with narrower legs.' });

  it('a recipe whose result describes another of its garment types is not offered (jeans never get the jacket)', () => {
    expect(matchEntries(jeans, none, [sashiko, kneePatch]).recipes.map((r) => r.id)).toEqual(['knee']);
  });

  it('close relatives count as the same garment: trousers for jeans, shirt for a blouse', () => {
    expect(matchEntries(jeans, none, [taper]).recipes.map((r) => r.id)).toEqual(['taper']);
    const blouse = vision({ garment_type: 'blouse', tags: ['blouse'] });
    const shirtHem = entry({ id: 'hem', tags: ['shirt', 'blouse'], garmentTypes: ['shirt', 'blouse'], result: 'The same shirt with a knotted hem.' });
    expect(matchEntries(blouse, none, [shirtHem]).recipes.map((r) => r.id)).toEqual(['hem']);
  });

  it('small redesigns of the same garment come before ones that turn it into something else, and are the free one', () => {
    const r = matchEntries(jeans, none, [toSkirt, kneePatch]);
    expect(r.recipes.map((x) => x.id)).toEqual(['knee', 'skirt']);
    expect(r.freeRecipeId).toBe('knee');
  });
});
