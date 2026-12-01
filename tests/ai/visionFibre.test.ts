import { describe, it, expect } from 'vitest';
import { parseVision, VISION_RESPONSE_SCHEMA } from '@/lib/ai/visionSchema';
import { OPENAI_VISION_SCHEMA } from '@/lib/ai/schemas';
import { VISION_PROMPT } from '@/lib/ai/prompts';
import { FIBRES, FABRICS } from '@/lib/domain/vocabulary';

const base = {
  is_garment: true, garment_type: 'shirt', category: 'top', parts: {}, pattern: '', colors: [],
  fabric_guess: { value: 'chambray', confidence: 0.7, alternatives: ['denim'] },
  condition_notes: '', visible_techniques: [], tags: [], named_styles: [],
};

describe('vision: fabric and fibre', () => {
  it('keeps a valid fibre_guess and fabric_seen_as, lowercased and trimmed', () => {
    const r = parseVision({ ...base, fibre_guess: { value: ' Cotton ', confidence: 0.6, alternatives: ['Linen'] }, fabric_seen_as: ' Bouclé ' });
    expect(r.fibre_guess).toEqual({ value: 'cotton', confidence: 0.6, alternatives: ['linen'] });
    expect(r.fabric_seen_as).toBe('bouclé');
  });

  it('a fibre outside FIBRES becomes empty, and its off-list alternatives are dropped', () => {
    const r = parseVision({ ...base, fibre_guess: { value: 'ramie', confidence: 0.4, alternatives: ['ramie', 'linen'] }, fabric_seen_as: '' });
    expect(r.fibre_guess).toEqual({ value: '', confidence: 0.4, alternatives: ['linen'] });
    expect(r.fabric_seen_as).toBe('');
  });

  it('fabric_seen_as is capped at 40 characters', () => {
    const r = parseVision({ ...base, fabric_seen_as: 'x'.repeat(80) });
    expect(r.fabric_seen_as).toHaveLength(40);
  });

  it('an old stored reading without the new fields still parses, with them absent', () => {
    const r = parseVision({ ...base, fabric_guess: { value: 'cotton', confidence: 0.6, alternatives: [] } });
    expect(r.fibre_guess).toBeUndefined();
    expect(r.fabric_seen_as).toBeUndefined();
    expect(r.fabric_guess.value).toBe('cotton');
  });

  it('the strict OpenAI schema requires fibre_guess (FIBRES) and fabric_seen_as; fabric_guess is FABRICS', () => {
    const s = OPENAI_VISION_SCHEMA as unknown as { required: string[]; properties: Record<string, any> };
    expect(s.required).toEqual(expect.arrayContaining(['fibre_guess', 'fabric_seen_as']));
    expect(s.properties.fibre_guess.additionalProperties).toBe(false);
    expect(s.properties.fibre_guess.properties.value.enum).toEqual([...FIBRES]);
    expect(s.properties.fabric_guess.properties.value.enum).toEqual([...FABRICS]);
    expect(s.properties.fabric_seen_as).toEqual({ type: 'string' });
  });

  it('the Gemini schema asks for both too', () => {
    const s = VISION_RESPONSE_SCHEMA as unknown as { required: string[]; properties: Record<string, any> };
    expect(s.required).toEqual(expect.arrayContaining(['fibre_guess', 'fabric_seen_as']));
    expect(s.properties.fibre_guess.properties.value.enum).toEqual([...FIBRES]);
    expect(s.properties.fabric_guess.properties.value.enum).toEqual([...FABRICS]);
  });

  it('layered garments are read as the outer piece', () => {
    expect(VISION_PROMPT).toContain('When garments are layered, describe only the outermost, most visible garment');
  });

  it('the prompt explains fabric vs fibre and lists both vocabularies', () => {
    expect(VISION_PROMPT).toContain('fibre_guess');
    expect(VISION_PROMPT).toContain('fabric_seen_as');
    expect(VISION_PROMPT).toContain(FIBRES.join(', '));
    expect(VISION_PROMPT).toContain(FABRICS.join(', '));
  });
});
