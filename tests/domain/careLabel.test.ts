import { describe, it, expect } from 'vitest';
import { mainFibre, type CareLabel } from '@/lib/domain/careLabel';
import { finishCareLabel, CARE_PROMPT } from '@/lib/ai/prompts';
import { OPENAI_CARE_SCHEMA } from '@/lib/ai/schemas';
import { FIBRES } from '@/lib/domain/vocabulary';

const label = (rows: [string, number | null][]): CareLabel => finishCareLabel({
  is_label: true, text: '', composition: rows.map(([fibre, percent]) => ({ fibre, percent })),
});

describe('mainFibre', () => {
  it('the highest-percent fibre', () => expect(mainFibre(label([['cotton', 98], ['elastane', 2]]))).toBe('cotton'));
  it('skips a fibre not on the list', () => expect(mainFibre(label([['ramie', 60], ['cotton', 40]]))).toBe('cotton'));
  it('with no percentages, the first listed fibre in printed order', () =>
    expect(mainFibre(label([['cotton', null], ['polyester', null]]))).toBe('cotton'));
  it('null when no fibre is on the list', () => expect(mainFibre(label([['ramie', 100]]))).toBeNull());
  it('percentages need not sum to 100', () => expect(mainFibre(label([['polyester', 40], ['cotton', 70]]))).toBe('cotton'));
  it('a fibre with a percentage outranks one without', () =>
    expect(mainFibre(label([['polyester', null], ['cotton', 30]]))).toBe('cotton'));
  it('an empty composition has no main fibre', () => expect(mainFibre(label([]))).toBeNull());
});

describe('finishCareLabel', () => {
  it('marks only FIBRES words as listed, lowercases, and maps common label names', () => {
    const l = finishCareLabel({ is_label: true, text: '95% COTTON 5% SPANDEX', composition: [
      { fibre: ' Cotton ', percent: 95 }, { fibre: 'Spandex', percent: 5 }, { fibre: 'ramie', percent: 0 }, { fibre: 'Polyamide', percent: 10 }] });
    expect(l.composition).toEqual([
      { fibre: 'cotton', percent: 95, listed: true },
      { fibre: 'elastane', percent: 5, listed: true },
      { fibre: 'ramie', percent: 0, listed: false },
      { fibre: 'nylon', percent: 10, listed: true },
    ]);
    expect(l.text).toBe('95% COTTON 5% SPANDEX');
    expect(l.isLabel).toBe(true);
  });

  it('clamps percentages to 0-100 and turns non-numbers into null; drops rows with no fibre name', () => {
    const l = finishCareLabel({ is_label: true, text: '', composition: [
      { fibre: 'cotton', percent: 140 }, { fibre: 'wool', percent: -3 }, { fibre: 'silk', percent: 'lots' }, { fibre: '', percent: 5 }] });
    expect(l.composition.map((c) => c.percent)).toEqual([100, 0, null]);
  });

  it('a photo that is not a label, or junk, is isLabel false with an empty composition', () => {
    expect(finishCareLabel({ is_label: false, text: '', composition: [] })).toEqual({ isLabel: false, text: '', composition: [] });
    expect(finishCareLabel('nonsense')).toEqual({ isLabel: false, text: '', composition: [] });
  });

  it('the strict schema asks for is_label, composition and text; the prompt names the fibre list', () => {
    const s = OPENAI_CARE_SCHEMA as unknown as { required: string[]; properties: Record<string, any> };
    expect(s.required).toEqual(['is_label', 'composition', 'text']);
    expect(s.properties.composition.items.required).toEqual(['fibre', 'percent']);
    expect(CARE_PROMPT).toContain(FIBRES.join(', '));
  });
});
