import { describe, it, expect } from 'vitest';
import { roomSections, sectionFor } from '@/lib/ui/closetRoom';
import { conceptSectionFor, groupConcepts, type ConceptCard } from '@/lib/ui/concepts';
import type { ClosetGarment } from '@/lib/db/closet';

const g = (id: string, over: Partial<ClosetGarment> = {}): ClosetGarment => ({
  id, category: 'clothing', name: `Piece ${id}`, imageKind: 'photo', tags: [], status: 'active',
  isUpcycled: false, scanId: null, recipeId: null, createdAt: '2026-11-22T00:00:00Z', imageUrl: null, needsCutout: false, ...over,
});

describe('room sections (slotFor on each piece)', () => {
  it('tops, outerwear, one-pieces and bottoms hang on the rail; accessories go on the shelf; shoes on the shoe shelf', () => {
    expect(sectionFor(g('a', { name: 'White t-shirt' }))).toBe('rail');
    expect(sectionFor(g('b', { name: 'Denim jacket' }))).toBe('rail');
    expect(sectionFor(g('c', { name: 'Linen dress' }))).toBe('rail');
    expect(sectionFor(g('d', { name: 'Wide jeans' }))).toBe('rail');
    expect(sectionFor(g('e', { category: 'accessory', name: 'Woven belt' }))).toBe('shelf');
    expect(sectionFor(g('f', { name: 'Canvas sneakers' }))).toBe('shoes');
    // Accessories by kind (owner, 2026-12-01): shoes uploaded as an accessory go with the shoes, the rest on the shelf.
    expect(sectionFor(g('h', { category: 'accessory', name: 'Black ankle boots' }))).toBe('shoes');
    expect(sectionFor(g('i', { category: 'accessory', name: 'Gold hoop earrings' }))).toBe('shelf');
    expect(sectionFor(g('j', { category: 'accessory', name: 'Silk scarf' }))).toBe('shelf');
  });

  it('reads the tags as well as the name', () => {
    expect(sectionFor(g('a', { name: 'New piece', tags: ['boots'] }))).toBe('shoes');
  });

  it('only sections that have pieces, always in the order rail, shelf, shoes', () => {
    const s = roomSections([g('belt', { category: 'accessory', name: 'Belt' }), g('tee', { name: 'Tee' })]);
    expect(s.map((x) => x.key)).toEqual(['rail', 'shelf']);
    expect(s[0].pieces.map((p) => p.id)).toEqual(['tee']);
    expect(roomSections([])).toEqual([]);
  });
});

const card = (id: string, over: Partial<ConceptCard> = {}): ConceptCard => ({
  id, imageUrl: `https://x/${id}.png`, title: `Concept ${id}`, createdAt: '2026-11-29T10:00:00Z',
  guideHref: `/guide/s/${id}`, section: 'tops', ...over,
});

describe('concept sections', () => {
  it('Tops = top, outer, one-piece; Bottoms = bottom; Accessories = accessory and shoes', () => {
    expect(conceptSectionFor('clothing', 'The same denim jacket shortened to the waist')).toBe('tops');
    expect(conceptSectionFor('clothing', 'A sleeveless dress with a gathered skirt')).toBe('tops');
    expect(conceptSectionFor('clothing', 'Shorts with a turned-up cuff')).toBe('bottoms');
    expect(conceptSectionFor('clothing', 'Canvas sneakers with new laces')).toBe('accessories');
    expect(conceptSectionFor('accessory', 'Anything')).toBe('accessories');
  });

  it('a piece made into an accessory counts as one (a tote made from jeans is a bag, not trousers)', () => {
    expect(conceptSectionFor('clothing', 'A sturdy rectangular tote bag with a flat bottom and two handles. Jeans into a tote bag')).toBe('accessories');
    expect(conceptSectionFor('clothing', 'A close-fitting beanie hat with a turned-up ribbed band.')).toBe('accessories');
    expect(conceptSectionFor('clothing', 'A narrow rectangular scarf with a short fringe at both ends.')).toBe('accessories');
  });

  it('always three sections, in order, with counts, empty ones included', () => {
    const groups = groupConcepts([card('a'), card('b', { section: 'accessories' }), card('c')]);
    expect(groups.map((s) => [s.key, s.title, s.cards.length])).toEqual([
      ['tops', 'Tops', 2], ['bottoms', 'Bottoms', 0], ['accessories', 'Accessories', 1],
    ]);
  });

  it('newest first within a section', () => {
    const [tops] = groupConcepts([card('old', { createdAt: '2026-11-01T00:00:00Z' }), card('new', { createdAt: '2026-11-29T00:00:00Z' })]);
    expect(tops.cards.map((c) => c.id)).toEqual(['new', 'old']);
  });
});
