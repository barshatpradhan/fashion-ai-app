import { describe, it, expect } from 'vitest';
import { validateLooks, validateSavedLook } from '@/lib/domain/outfits';
import type { Garment } from '@/lib/domain/types';

const g = (id: string, over: Partial<Garment> = {}): Garment => ({
  id, category: 'clothing', status: 'active', isUpcycled: false, tags: [], name: id, cutoutPath: `u/${id}.png`,
  imageKind: 'photo', ...over,
});

const closet = [g('a'), g('b'), g('c'), g('d'), g('e'), g('old', { status: 'transformed' })];
const look = (garmentIds: string[], over: Record<string, unknown> = {}) =>
  ({ name: 'Soft weekend', reason: 'Easy layers in calm colours.', garmentIds, ...over });

describe('validateLooks', () => {
  it('keeps a valid Look from a {looks} payload', () => {
    expect(validateLooks({ looks: [look(['a', 'b'])] }, closet)).toEqual([
      { name: 'Soft weekend', reason: 'Easy layers in calm colours.', garmentIds: ['a', 'b'] },
    ]);
  });

  it('drops a Look with an unknown id', () => {
    expect(validateLooks({ looks: [look(['a', 'zzz'])] }, closet)).toEqual([]);
  });

  it('drops a Look that uses a transformed id', () => {
    expect(validateLooks({ looks: [look(['a', 'old'])] }, closet)).toEqual([]);
  });

  it('drops a Look with fewer than 2 or more than 4 items', () => {
    expect(validateLooks({ looks: [look(['a'])] }, closet)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'b', 'c', 'd', 'e'])] }, closet)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'b', 'c', 'd'])] }, closet)).toHaveLength(1);
  });

  it('counts a repeated id once', () => {
    expect(validateLooks({ looks: [look(['a', 'a'])] }, closet)).toEqual([]);
  });

  it('drops a Look without the upcycled piece when the closet has an active one', () => {
    const withUp = [...closet, g('up', { isUpcycled: true })];
    expect(validateLooks({ looks: [look(['a', 'b'])] }, withUp)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'up'])] }, withUp)).toHaveLength(1);
  });

  it('ignores an upcycled piece that is no longer active', () => {
    const withOldUp = [...closet, g('up', { isUpcycled: true, status: 'transformed' })];
    expect(validateLooks({ looks: [look(['a', 'b'])] }, withOldUp)).toHaveLength(1);
  });

  it('drops a Look that mentions shopping or a URL', () => {
    expect(validateLooks({ looks: [look(['a', 'b'], { reason: 'pair with a tee from the store' })] }, closet)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'b'], { name: 'BUY this' })] }, closet)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'b'], { reason: 'Shop the look' })] }, closet)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'b'], { reason: 'see https://example.com' })] }, closet)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'b'], { reason: 'see www.example.com' })] }, closet)).toEqual([]);
    expect(validateLooks({ looks: [look(['a', 'b'], { reason: 'like example.shop' })] }, closet)).toEqual([]);
    // Word boundaries: "restored" is fine.
    expect(validateLooks({ looks: [look(['a', 'b'], { reason: 'A restored classic.' })] }, closet)).toHaveLength(1);
  });

  it('returns at most 3 Looks', () => {
    const raw = { looks: [look(['a', 'b']), look(['a', 'c']), look(['a', 'd']), look(['b', 'c']), look(['b', 'd'])] };
    expect(validateLooks(raw, closet)).toHaveLength(3);
  });

  it('accepts the writer\'s "note" as the reason and skips malformed entries', () => {
    const raw = { looks: [null, 'x', { name: 'N', garmentIds: 'a' }, { name: 'Linen day', note: 'Breezy.', garmentIds: ['a', 'b'] }] };
    expect(validateLooks(raw, closet)).toEqual([{ name: 'Linen day', reason: 'Breezy.', garmentIds: ['a', 'b'] }]);
  });

  it('returns [] for garbage', () => {
    expect(validateLooks(null, closet)).toEqual([]);
    expect(validateLooks({ looks: 'no' }, closet)).toEqual([]);
  });
});

describe('validateSavedLook', () => {
  it('checks ids and text but not the upcycled rule', () => {
    const withUp = [...closet, g('up', { isUpcycled: true })];
    expect(validateSavedLook(look(['a', 'b']), withUp)).toEqual(look(['a', 'b']));
    expect(validateSavedLook(look(['a', 'old']), withUp)).toBeNull();
    expect(validateSavedLook(look(['a', 'b'], { reason: 'buy it' }), withUp)).toBeNull();
  });
});

describe('no invented history in Looks', () => {
  it.each([
    ['reason', 'A nod to 1970s Parisian style.'],
    ['reason', 'Inspired by 19th-century workwear.'],
    ['reason', 'Its origins lie in Breton fishermen.'],
    ['reason', 'A traditional pairing.'],
    ['reason', 'Celebrates your heritage.'],
    ['name', '90s revival'],
    ['reason', 'Rooted in the history of denim.'],
  ])('drops a Look whose %s makes a history claim: %s', (field, text) => {
    expect(validateLooks({ looks: [look(['a', 'b'], { [field]: text })] }, closet)).toEqual([]);
  });

  it('keeps ordinary styling language (e.g. "original")', () => {
    expect(validateLooks({ looks: [look(['a', 'b'], { reason: 'Keeps the original denim front and centre.' })] }, closet)).toHaveLength(1);
  });
});

// Owner, 2026-12-01: "check whether Style me mismatches clothes". A Look must be an outfit someone can wear:
// a one-piece, or a bottom with something on top; one piece per slot; never a dress with a skirt or trousers.
describe('validateLooks: a wearable outfit', () => {
  const wardrobe = [
    g('tee', { name: 'White tee', tags: ['t-shirt'] }), g('shirt', { name: 'Striped shirt', tags: ['shirt'] }),
    g('jacket', { name: 'Denim jacket', tags: ['jacket'] }), g('coat', { name: 'Wool coat', tags: ['coat'] }),
    g('skirt', { name: 'Black maxi skirt', tags: ['skirt'] }), g('jeans', { name: 'Blue jeans', tags: ['jeans'] }),
    g('dress', { name: 'Red dress', tags: ['dress'] }), g('jumpsuit', { name: 'Burgundy jumpsuit', tags: ['jumpsuit'] }),
    g('boots', { name: 'Ankle boots', tags: [] }), g('mystery', { name: 'New piece', tags: [] }),
  ];
  const ok = (ids: string[]) => validateLooks({ looks: [look(ids)] }, wardrobe).length === 1;

  it('keeps top + bottom, outer + bottom, top + outer + bottom, a one-piece with a layer or shoes', () => {
    expect(ok(['tee', 'jeans'])).toBe(true);
    expect(ok(['jacket', 'skirt'])).toBe(true);
    expect(ok(['tee', 'jacket', 'skirt'])).toBe(true);
    expect(ok(['dress', 'jacket'])).toBe(true);
    expect(ok(['jumpsuit', 'boots'])).toBe(true);
  });

  it('drops two of the same slot', () => {
    expect(ok(['tee', 'shirt', 'jeans'])).toBe(false);
    expect(ok(['tee', 'skirt', 'jeans'])).toBe(false);
    expect(ok(['jacket', 'coat', 'jeans'])).toBe(false);
    expect(ok(['dress', 'jumpsuit'])).toBe(false);
  });

  it('drops a one-piece worn with a bottom or a top', () => {
    expect(ok(['dress', 'skirt'])).toBe(false);
    expect(ok(['jumpsuit', 'jeans'])).toBe(false);
    expect(ok(['dress', 'tee'])).toBe(false);
  });

  it('drops a look with nothing on the legs, or nothing on top', () => {
    expect(ok(['tee', 'jacket'])).toBe(false);
    expect(ok(['jeans', 'boots'])).toBe(false);
  });

  it('a piece it cannot place ("New piece", no tags) is not judged, so it can fill the gap', () => {
    expect(ok(['mystery', 'jeans'])).toBe(true);
    expect(ok(['tee', 'mystery'])).toBe(true);
  });
});

// Seen live (2026-12-01): a look named "Simple Skirt" was a jumpsuit and a coat. The name and reason may only name
// garments the look actually has.
describe('validateLooks: the name matches the clothes', () => {
  const wardrobe = [
    g('jumpsuit', { name: 'Burgundy jumpsuit', tags: ['jumpsuit'] }), g('coat', { name: 'Wool coat', tags: ['coat'] }),
    g('tee', { name: 'White tee', tags: ['t-shirt'] }), g('trousers', { name: 'Beige trousers', tags: ['pants'] }),
  ];
  const kept = (name: string, reason: string, ids: string[]) => validateLooks({ looks: [look(ids, { name, reason })] }, wardrobe).length === 1;

  it('drops a look whose name or reason names a garment it does not have', () => {
    expect(kept('Simple Skirt', 'An easy layer.', ['jumpsuit', 'coat'])).toBe(false);
    expect(kept('Easy evening', 'The dress and coat feel polished.', ['jumpsuit', 'coat'])).toBe(false);
  });

  it('keeps one whose words match its pieces, synonyms included (pants and trousers, tee and t-shirt)', () => {
    expect(kept('Polished jumpsuit', 'A warm coat over the jumpsuit.', ['jumpsuit', 'coat'])).toBe(true);
    expect(kept('Tee and trousers', 'Wide pants with a plain t-shirt.', ['tee', 'trousers'])).toBe(true);
    expect(kept('Soft weekend', 'Easy layers in calm colours.', ['tee', 'trousers'])).toBe(true);
  });

  it('"t-shirt" in the text is not read as a separate "shirt"', () => {
    const plain = [g('tee', { name: 'White tee', tags: [] }), g('trousers', { name: 'Beige trousers', tags: [] })];
    expect(validateLooks({ looks: [look(['tee', 'trousers'], { name: 'Easy day', reason: 'A white t-shirt with trousers.' })] }, plain)).toHaveLength(1);
  });
});

// Accessories (owner, 2026-12-01): a look may add them, one per place (one pair of shoes, one hat, one pair of
// earrings, one belt), up to two at the neck, any in the hand. They never make a look wearable on their own.
describe('validateLooks: accessories', () => {
  const acc = (id: string, name: string) => g(id, { name, category: 'accessory' });
  const wardrobe = [
    g('tee', { name: 'White tee', tags: ['t-shirt'] }), g('jeans', { name: 'Blue jeans', tags: ['jeans'] }),
    acc('boots', 'Black ankle boots'), acc('sneakers', 'White sneakers'), acc('hoops', 'Gold hoop earrings'),
    acc('studs', 'Pearl studs'), acc('scarf', 'Silk scarf'), acc('bag', 'Canvas tote bag'),
  ];
  const ok = (ids: string[]) => validateLooks({ looks: [look(ids)] }, wardrobe).length === 1;

  it('keeps an outfit with accessories in different places', () => {
    expect(ok(['tee', 'jeans', 'boots', 'hoops'])).toBe(true);
    expect(ok(['tee', 'jeans', 'scarf', 'bag'])).toBe(true);
  });

  it('drops two pairs of shoes or two pairs of earrings', () => {
    expect(ok(['tee', 'jeans', 'boots', 'sneakers'])).toBe(false);
    expect(ok(['tee', 'jeans', 'hoops', 'studs'])).toBe(false);
  });

  it('accessories alone are not an outfit', () => {
    expect(ok(['boots', 'bag'])).toBe(false);
  });
});

// Owner, 2026-12-01: "Style me should be smart enough which dress goes for which event, accurately". A look that puts
// a clearly too-casual piece into a dressier occasion is dropped; relaxed occasions take anything.
describe('validateLooks: the occasion', () => {
  const wardrobe = [
    g('tee', { name: 'White tee', tags: ['t-shirt'] }), g('shirt', { name: 'Silk blouse', tags: ['blouse', 'silk'] }),
    g('hoodie', { name: 'Grey hoodie', tags: ['hoodie'] }), g('joggers', { name: 'Grey joggers', tags: [] }),
    g('jeans', { name: 'Blue jeans', tags: ['jeans', 'denim'] }), g('trousers', { name: 'Black tailored trousers', tags: ['pants'] }),
    g('shorts', { name: 'Denim shorts', tags: ['shorts'] }), g('dress', { name: 'Satin slip dress', tags: ['dress', 'satin'] }),
    g('blazer', { name: 'Navy blazer', tags: ['blazer'] }),
    g('sneakers', { name: 'White sneakers', category: 'accessory', tags: ['sneakers'] }),
    g('heels', { name: 'Black heels', category: 'accessory', tags: ['heels'] }),
  ];
  const ok = (ids: string[], occasion: string) => validateLooks({ looks: [look(ids)] }, wardrobe, occasion).length === 1;

  it('work: no hoodies, joggers, shorts or graphic tees', () => {
    expect(ok(['hoodie', 'trousers'], 'work')).toBe(false);
    expect(ok(['shirt', 'joggers'], 'work')).toBe(false);
    expect(ok(['shirt', 'shorts'], 'work')).toBe(false);
    expect(ok(['shirt', 'trousers', 'blazer'], 'work')).toBe(true);
  });

  it('event: the dressiest, so no jeans, sneakers, tees or shorts either', () => {
    expect(ok(['tee', 'trousers'], 'event')).toBe(false);
    expect(ok(['shirt', 'jeans'], 'event')).toBe(false);
    expect(ok(['dress', 'sneakers'], 'event')).toBe(false);
    expect(ok(['dress', 'heels'], 'event')).toBe(true);
  });

  it('evening: no hoodies, joggers or shorts; jeans with a dressy top are fine', () => {
    expect(ok(['hoodie', 'jeans'], 'evening')).toBe(false);
    expect(ok(['shirt', 'jeans', 'heels'], 'evening')).toBe(true);
  });

  it('everyday and weekend take anything wearable, and no occasion means everyday', () => {
    expect(ok(['hoodie', 'joggers'], 'weekend')).toBe(true);
    expect(ok(['tee', 'shorts'], 'everyday')).toBe(true);
    expect(validateLooks({ looks: [look(['hoodie', 'joggers'])] }, wardrobe)).toHaveLength(1);
  });
});
