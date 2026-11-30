import { describe, it, expect } from 'vitest';
import { embeddedVision, embeddedGuideText, embeddedConcept } from '@/lib/db/aiOutputs';
import { bucketFor, byBucket, conceptPath } from '@/lib/db/buckets';

describe('ai_outputs embeds', () => {
  it('reads the vision output whether PostgREST returns an object or an array', () => {
    expect(embeddedVision({ vision: { output: { garment_type: 'shirt' } } })).toEqual({ garment_type: 'shirt' });
    expect(embeddedVision({ vision: [{ output: { garment_type: 'dress' } }] })).toEqual({ garment_type: 'dress' });
    expect(embeddedVision({ vision: null })).toBeNull();
    expect(embeddedVision(null)).toBeNull();
  });
  it('reads guide text and the Concept label as runRender compares it', () => {
    expect(embeddedGuideText({ text: { output: { steps: ['a'] } } })).toEqual({ steps: ['a'] });
    expect(embeddedConcept({ image: { image_path: 'u/concept-s-r.png', provider: 'openai', version: 'photo-v1' } }))
      .toEqual({ path: 'u/concept-s-r.png', provider: 'openai:photo-v1' });
    expect(embeddedConcept({ image: { image_path: 'u/concept-s-r.png', provider: 'openai', version: null } }))
      .toEqual({ path: 'u/concept-s-r.png', provider: 'openai' });
    expect(embeddedConcept({ image: null })).toBeNull();
  });
});

describe('buckets', () => {
  it('Concept images go to ai-images, user photos to garments', () => {
    expect(bucketFor(conceptPath('u', 's', 'r'))).toBe('ai-images');
    expect(bucketFor('u/abc.jpg')).toBe('garments');
    expect(bucketFor('u/abc-cutout.png')).toBe('garments');
    expect([...byBucket(['u/a.jpg', 'u/concept-s-r.png', 'u/b.png'])]).toEqual([
      ['garments', ['u/a.jpg', 'u/b.png']], ['ai-images', ['u/concept-s-r.png']],
    ]);
  });
});
