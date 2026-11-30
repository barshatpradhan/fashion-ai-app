import { describe, it, expect } from 'vitest';
import { guidePrompt } from '@/lib/ai/prompts';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';

const v = {
  is_garment: true, garment_type: 'shirt', category: 'top', parts: {}, pattern: 'solid', colors: [],
  fabric_guess: { value: 'cotton', confidence: 0.9, alternatives: [] }, condition_notes: '', visible_techniques: [], tags: [], named_styles: [],
} as VisionResult;
const recipe: KbEntry = { id: 'r1', kind: 'redesign', title: 'Crop it', body: 'b', tags: [], status: 'reviewed', steps: ['Cut'] };
const garment: KbEntry = {
  id: 'g1', kind: 'garment', title: 'About the shirt', body: '', tags: ['shirt'], status: 'reviewed', garmentType: 'shirt',
  parts: ['collar', 'button placket', 'yoke'], construction: 'Front panels, a back with a yoke, set-in sleeves and cuffs.',
  recognise: 'Not for the writer', remakesWell: 'Not for the writer',
};

describe('guide writer and garment knowledge', () => {
  it('passes the garment entry\'s parts and construction notes to the writer, as an entry it may use', () => {
    const p = guidePrompt(v, recipe, [], garment);
    expect(p).toContain('button placket');
    expect(p).toContain('Front panels, a back with a yoke');
    expect(p).toMatch(/Garment entry/);
    // Only parts and construction: the rest of the entry is for the result page.
    expect(p).not.toContain('Not for the writer');
    // Still: nothing beyond the entries.
    expect(p).toMatch(/Do not add any new facts beyond the entries provided/);
  });

  it('without a garment entry, the prompt is unchanged', () => {
    expect(guidePrompt(v, recipe, [], null)).toBe(guidePrompt(v, recipe, []));
    expect(guidePrompt(v, recipe, [])).not.toMatch(/Garment entry/);
  });
});
