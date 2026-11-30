import { describe, it, expect } from 'vitest';
import { matchEntries } from '@/lib/domain/matching';
import type { KbEntry } from '@/lib/domain/types';
import type { VisionResult } from '@/lib/ai/visionSchema';

const garment = (type: string, status: KbEntry['status'] = 'reviewed'): KbEntry => ({
  id: `garment-${type}`, kind: 'garment', title: `About the ${type}`, body: 'b', tags: [type], status,
  garmentType: type, parts: ['collar', 'cuffs'], construction: 'Sewn from a front, a back and two sleeves.',
});
const scan = (garment_type: string, tags: string[] = [], category: VisionResult['category'] = 'top'): VisionResult => ({
  is_garment: true, garment_type, category, parts: {}, pattern: 'solid', colors: [],
  fabric_guess: { value: 'cotton', confidence: 0.9, alternatives: [] },
  condition_notes: '', visible_techniques: [], tags, named_styles: [],
});
const kb = [garment('shirt'), garment('jacket'), garment('dress', 'draft')];

describe('garment knowledge ("About this garment")', () => {
  it('is the reviewed row for the scanned type', () => {
    expect(matchEntries(scan('shirt'), { namedStyles: [] }, kb).garmentNote?.id).toBe('garment-shirt');
  });

  it('matches the type written in any case or with spaces ("T Shirt" -> t-shirt)', () => {
    const tee = garment('t-shirt');
    expect(matchEntries(scan('T Shirt'), { namedStyles: [] }, [tee]).garmentNote?.id).toBe('garment-t-shirt');
  });

  it('falls back to a garment-type tag when the reading is free text ("Denim jacket" tagged jacket)', () => {
    expect(matchEntries(scan('Denim jacket', ['jacket', 'denim']), { namedStyles: [] }, kb).garmentNote?.id).toBe('garment-jacket');
  });

  it('uses the type the user corrected to', () => {
    expect(matchEntries(scan('shirt'), { namedStyles: [], garmentType: 'jacket' }, kb).garmentNote?.id).toBe('garment-jacket');
  });

  it('never shows a draft row', () => {
    expect(matchEntries(scan('dress', [], 'dress'), { namedStyles: [] }, kb).garmentNote).toBeNull();
  });

  it('is null when there is no row for the type, and for accessories', () => {
    expect(matchEntries(scan('skirt', ['skirt'], 'bottom'), { namedStyles: [] }, kb).garmentNote).toBeNull();
    expect(matchEntries(scan('bag', ['bag'], 'accessory'), { namedStyles: [] }, [garment('bag')]).garmentNote).toBeNull();
  });

  it('is never mixed into recipes, history or fabric notes', () => {
    const m = matchEntries(scan('shirt', ['shirt']), { namedStyles: [] }, kb);
    expect([...m.recipes, ...m.history, ...m.fabricNotes].some((e) => e.kind === 'garment')).toBe(false);
  });
});
