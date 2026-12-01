import { describe, it, expect } from 'vitest';
import { stylePrompt } from '@/lib/ai/prompts';
import { DEFAULT_STYLE_PROFILE, type Garment } from '@/lib/domain/types';

// Owner, 2026-12-01: Style me must not mismatch clothes. The stylist is told the wearable-outfit rules and which slot
// each piece fills (the same rules validateLooks enforces), so it does not waste looks that get dropped.
const g = (id: string, name: string, tags: string[]): Garment =>
  ({ id, category: 'clothing', status: 'active', isUpcycled: false, tags, name, cutoutPath: '', imageKind: 'photo' });

describe('stylePrompt', () => {
  const p = stylePrompt([g('1', 'Denim jacket', ['jacket']), g('2', 'Black maxi skirt', ['skirt']), g('3', 'New piece', [])], DEFAULT_STYLE_PROFILE, 'evening');

  it('gives each piece its slot (unknown when the name and tags do not say)', () => {
    expect(p).toContain('"slot":"outer"');
    expect(p).toContain('"slot":"bottom"');
    expect(p).toContain('"slot":"unknown"');
  });

  it('states the wearable-outfit rules', () => {
    expect(p).toMatch(/one-piece.*or.*bottom/i);
    expect(p).toMatch(/at most one (piece )?per slot/i);
    expect(p).toMatch(/never.*one-piece.*(top|bottom)/i);
  });
});
