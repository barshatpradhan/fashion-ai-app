import { describe, it, expect } from 'vitest';
import { toKbEntry } from '@/lib/kb/entries';

// kb_items rows selected with KB_SELECT: the detail row comes embedded (PostgREST may give an object or a list).
const item = { id: 'uuid-1', slug: 'r', title: 'T', tags: ['shirt'], status: 'reviewed', position: 0 };

describe('toKbEntry (split tables)', () => {
  it("carries a recipe's result line, or leaves it out when null", () => {
    const recipe = { body: 'B', difficulty: 'beginner', time_estimate: null, tools: ['scissors'], steps: ['a'], garment_types: [], skills: [] };
    expect(toKbEntry({ ...item, kind: 'redesign', recipe: { ...recipe, result: 'A flat bag.' } }).result).toBe('A flat bag.');
    expect(toKbEntry({ ...item, kind: 'redesign', recipe: [{ ...recipe, result: null }] }).result).toBeUndefined();
  });

  it('keeps the uuid as the id (what scan_matches, guides and ai_outputs link to)', () => {
    expect(toKbEntry({ ...item, kind: 'fabric', fabric: { fabric: 'cotton', body: 'B' } }).id).toBe('uuid-1');
  });

  it('maps each kind\'s own fields', () => {
    const r = toKbEntry({ ...item, kind: 'redesign', recipe: { body: 'B', difficulty: 'advanced', time_estimate: '3 hours', tools: ['machine'], steps: ['a', 'b'], result: null, garment_types: ['shirt'], skills: ['hemming'] } });
    expect(r).toMatchObject({ body: 'B', difficulty: 'advanced', timeEstimate: '3 hours', tools: ['machine'], steps: ['a', 'b'], garmentTypes: ['shirt'], skills: ['hemming'] });
    const h = toKbEntry({ ...item, kind: 'history', history: { named_style: 'seersucker', body: 'H', era: '17th century', sources: [{ citation: 'c', url: 'https://a.b', accessed: 'd' }] } });
    expect(h).toMatchObject({ namedStyle: 'seersucker', era: '17th century', body: 'H' });
    expect(h.sources).toHaveLength(1);
    const f = toKbEntry({ ...item, kind: 'fabric', fabric: { fabric: 'denim', body: 'F', care: 'Wash cold.', sewing_tips: 'Use a denim needle.', cutting_tips: null } });
    expect(f).toMatchObject({ fabric: 'denim', care: 'Wash cold.', sewingTips: 'Use a denim needle.' });
    expect(f.cuttingTips).toBeUndefined();
    const g = toKbEntry({ ...item, kind: 'garment', garment: { garment_type: 'shirt', body: null, parts: ['collar'], construction: 'C', recognise: null, remakes_well: 'R', common_fabrics: ['cotton'] } });
    expect(g).toMatchObject({ garmentType: 'shirt', parts: ['collar'], construction: 'C', remakesWell: 'R', commonFabrics: ['cotton'], body: '' });
  });

  it('never carries another kind\'s fields', () => {
    const f = toKbEntry({ ...item, kind: 'fabric', fabric: { fabric: 'denim', body: 'F' } });
    expect(f).not.toHaveProperty('steps');
    expect(f).not.toHaveProperty('garmentType');
  });
});
