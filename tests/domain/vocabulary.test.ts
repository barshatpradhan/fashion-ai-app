import { describe, it, expect } from 'vitest';
import { FIBRES, FABRICS, NAMED_STYLES, PATTERNS, GENERIC_TAGS } from '@/lib/domain/vocabulary';
import { isFibre, isFabric, splitLegacyFabric } from '@/lib/domain/material';

const OLD_20 = ['cotton', 'linen', 'silk', 'wool', 'denim', 'polyester', 'polyester blend', 'nylon', 'rayon', 'viscose',
  'chiffon', 'satin', 'cashmere', 'leather', 'knit', 'velvet', 'corduroy', 'fleece', 'jersey', 'tweed'];

describe('fibre and fabric vocabularies', () => {
  it('every one of the old 20 words survives in exactly one of FIBRES / FABRICS', () => {
    for (const w of OLD_20) {
      expect(Number((FIBRES as readonly string[]).includes(w)) + Number((FABRICS as readonly string[]).includes(w)), w).toBe(1);
    }
  });

  it('no word is in two of FIBRES, FABRICS, NAMED_STYLES and the pattern tags', () => {
    const lists: Record<string, readonly string[]> = { FIBRES, FABRICS, NAMED_STYLES, PATTERNS };
    const names = Object.keys(lists);
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const shared = lists[names[i]].filter((w) => lists[names[j]].includes(w));
        expect(shared, `${names[i]} ∩ ${names[j]}`).toEqual([]);
      }
    }
  });

  it('seersucker stays a Named Style, houndstooth a pattern tag', () => {
    expect(FABRICS).not.toContain('seersucker');
    expect(FABRICS).not.toContain('houndstooth');
    expect(NAMED_STYLES).toContain('seersucker');
    expect(PATTERNS).toContain('houndstooth');
  });

  it('lists are lowercase, unique and sized', () => {
    expect(FIBRES.length).toBeGreaterThanOrEqual(15);
    expect(FABRICS.length).toBeGreaterThanOrEqual(40);
    for (const w of [...FIBRES, ...FABRICS]) expect(w).toBe(w.trim().toLowerCase());
    expect(new Set(FIBRES).size).toBe(FIBRES.length);
    expect(new Set(FABRICS).size).toBe(FABRICS.length);
  });

  it('both lists are generic tags', () => {
    for (const w of [...FIBRES, ...FABRICS]) expect(GENERIC_TAGS).toContain(w);
  });

  it('isFibre / isFabric', () => {
    expect(isFibre('cotton')).toBe(true);
    expect(isFibre('denim')).toBe(false);
    expect(isFabric('chambray')).toBe(true);
    expect(isFabric(' Denim ')).toBe(true);
  });

  it('splitLegacyFabric maps old values', () => {
    expect(splitLegacyFabric('cotton')).toEqual({ fabric: null, fibre: 'cotton' });
    expect(splitLegacyFabric('polyester blend')).toEqual({ fabric: null, fibre: 'polyester blend' });
    expect(splitLegacyFabric('knit')).toEqual({ fabric: 'knit', fibre: null });
    expect(splitLegacyFabric('nonsense')).toEqual({ fabric: null, fibre: null });
    expect(splitLegacyFabric(null)).toEqual({ fabric: null, fibre: null });
  });
});

// Owner, 2026-12-01: upload accessories such as shoes, scarves and earrings. Their words are tags, so the closet keeps
// them (filterTags) and each is placed and cut out by what it is.
describe('accessory words', () => {
  it('are generic tags, lowercase and unique, and include shoes, earrings and the rest', async () => {
    const { ACCESSORY_TAGS } = await import('@/lib/domain/vocabulary');
    for (const w of ['shoes', 'boots', 'earrings', 'necklace', 'bracelet', 'watch', 'sunglasses']) expect(ACCESSORY_TAGS).toContain(w);
    for (const w of ACCESSORY_TAGS) { expect(GENERIC_TAGS).toContain(w); expect(w).toBe(w.toLowerCase()); }
    expect(new Set(ACCESSORY_TAGS).size).toBe(ACCESSORY_TAGS.length);
  });
});
