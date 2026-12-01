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

// Owner's screenshots (2026-12-01): a puffer jacket was read as a coat and matched trench-coat history and wool-coat
// recipes. The vision prompt says how to describe padded (puffer) outerwear.
describe('VISION_PROMPT: puffer jackets', () => {
  it('reads a padded jacket as quilted, tags it jacket (coat only when long), and names it a puffer', async () => {
    const { VISION_PROMPT } = await import('@/lib/ai/prompts');
    expect(VISION_PROMPT).toMatch(/puffer/i);
    expect(VISION_PROMPT).toMatch(/"quilted"/);
    expect(VISION_PROMPT).toMatch(/"coat" only/i);
  });
});

// Owner, 2026-12-01: Style me must know which pieces suit which occasion. The stylist is told what the chosen one
// calls for (and what it rules out), the same rules validateLooks enforces.
describe('stylePrompt: the occasion', () => {
  const closet = [g('1', 'Navy blazer', ['blazer']), g('2', 'Black trousers', ['pants'])];
  it('describes the chosen occasion and rules out what does not suit it', () => {
    const work = stylePrompt(closet, DEFAULT_STYLE_PROFILE, 'work');
    expect(work).toMatch(/Occasion: work/);
    expect(work).toMatch(/tailored|polished/i);
    expect(work).toMatch(/no hoodies/i);
    const event = stylePrompt(closet, DEFAULT_STYLE_PROFILE, 'event');
    expect(event).toMatch(/dressiest/i);
    expect(event).toMatch(/no jeans/i);
  });
  it('everyday is relaxed', () => {
    expect(stylePrompt(closet, DEFAULT_STYLE_PROFILE)).toMatch(/Occasion: everyday[\s\S]*relaxed/i);
  });
});
