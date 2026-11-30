import { describe, it, expect } from 'vitest';
import { effectiveMaterial, confirmedForScan, type MaterialScan } from '@/lib/domain/material';
import { confirmedFromCorrections } from '@/lib/domain/corrections';
import type { VisionResult } from '@/lib/ai/visionSchema';

const vision = (over: Partial<VisionResult> = {}): VisionResult => ({
  is_garment: true, garment_type: 'shirt', category: 'top', parts: {}, pattern: '', colors: [],
  fabric_guess: { value: 'chambray', confidence: 0.8, alternatives: [] },
  fibre_guess: { value: 'cotton', confidence: 0.5, alternatives: [] }, fabric_seen_as: '',
  condition_notes: '', visible_techniques: [], tags: [], named_styles: [], ...over,
});
const scan = (over: Partial<MaterialScan> = {}): MaterialScan => ({
  fabricFinal: null, fibreFinal: null, fibreSource: null, labelComposition: null, ...over,
});
const none = { namedStyles: [] };

describe('effectiveMaterial', () => {
  it('a new scan: fabric and fibre from the vision reading', () => {
    expect(effectiveMaterial(vision(), scan({ fabricFinal: 'chambray', fibreFinal: 'cotton', fibreSource: 'vision' }), none))
      .toEqual({ fabric: 'chambray', fibre: 'cotton', fibreSource: 'vision', seenAs: null, composition: null });
  });

  it('a label reading wins over the vision fibre and brings its composition', () => {
    const composition = [{ fibre: 'linen', percent: 55, listed: true }, { fibre: 'cotton', percent: 45, listed: true }];
    const m = effectiveMaterial(vision(), scan({ fibreFinal: 'linen', fibreSource: 'label', labelComposition: composition }), none);
    expect(m).toMatchObject({ fibre: 'linen', fibreSource: 'label', composition });
  });

  it('the stored fibre is the latest of label and user: a user fibre after the label wins', () => {
    const c = confirmedFromCorrections([{ field: 'fibre', aiValue: 'linen', userValue: 'hemp' }]);
    const m = effectiveMaterial(vision(), scan({ fibreFinal: 'hemp', fibreSource: 'user' }), c);
    expect(m).toMatchObject({ fibre: 'hemp', fibreSource: 'user' });
  });

  it('a user fibre correction wins over the vision guess', () => {
    const c = confirmedFromCorrections([{ field: 'fibre', aiValue: 'cotton', userValue: 'linen' }]);
    expect(effectiveMaterial(vision(), scan(), c)).toMatchObject({ fibre: 'linen', fibreSource: 'user' });
  });

  it('a user fabric correction wins, and clears the AI off-list name', () => {
    const c = confirmedFromCorrections([{ field: 'fabric', aiValue: 'chambray', userValue: 'denim' }]);
    expect(effectiveMaterial(vision({ fabric_seen_as: 'astrakhan' }), scan(), c)).toMatchObject({ fabric: 'denim', seenAs: null });
  });

  it('an off-list reading: seenAs is the AI name, fabric the closest listed', () => {
    expect(effectiveMaterial(vision({ fabric_seen_as: 'Astrakhan', fabric_guess: { value: 'sherpa', confidence: 0.6, alternatives: [] } }), scan(), none))
      .toMatchObject({ fabric: 'sherpa', seenAs: 'astrakhan' });
  });

  it('an AI "own name" that is a listed word, or the guess itself, is not an off-list reading', () => {
    expect(effectiveMaterial(vision({ fabric_seen_as: 'chambray' }), scan(), none).seenAs).toBeNull();
    expect(effectiveMaterial(vision({ fabric_seen_as: 'denim' }), scan(), none).seenAs).toBeNull();
    expect(effectiveMaterial(vision({ fabric_seen_as: 'cotton' }), scan(), none).seenAs).toBeNull();
  });

  it('a vision fibre outside the list ("") is no fibre', () => {
    expect(effectiveMaterial(vision({ fibre_guess: { value: '', confidence: 0.2, alternatives: [] } }), scan(), none))
      .toMatchObject({ fibre: null, fibreSource: null });
  });

  describe('old scans (one word for fibre or fabric), mapped at read time', () => {
    const old = (value: string) => vision({ fabric_guess: { value, confidence: 0.6, alternatives: [] }, fibre_guess: undefined, fabric_seen_as: undefined });

    it('"cotton" becomes the fibre, with no fabric', () => {
      expect(effectiveMaterial(old('cotton'), scan({ fabricFinal: 'cotton' }), none))
        .toEqual({ fabric: null, fibre: 'cotton', fibreSource: 'vision', seenAs: null, composition: null });
    });
    it('"polyester blend" becomes the fibre', () => {
      expect(effectiveMaterial(old('polyester blend'), scan({ fabricFinal: 'polyester blend' }), none)).toMatchObject({ fabric: null, fibre: 'polyester blend' });
    });
    it('"knit" stays the fabric, with no fibre', () => {
      expect(effectiveMaterial(old('knit'), scan({ fabricFinal: 'knit' }), none)).toMatchObject({ fabric: 'knit', fibre: null, fibreSource: null });
    });
    it('an old fabric correction to "wool" is the user fibre, and the old guess is no longer the fabric', () => {
      const c = confirmedFromCorrections([{ field: 'fabric', aiValue: 'denim', userValue: 'wool' }]);
      expect(effectiveMaterial(old('denim'), scan({ fabricFinal: 'wool' }), c)).toMatchObject({ fabric: null, fibre: 'wool', fibreSource: 'user' });
    });
  });
});

describe('confirmedFromCorrections / confirmedForScan', () => {
  it('the latest fibre correction is the confirmed fibre', () => {
    const c = confirmedFromCorrections([
      { field: 'fibre', aiValue: 'cotton', userValue: 'linen' }, { field: 'fibre', aiValue: 'linen', userValue: 'hemp' }]);
    expect(c.fibre).toBe('hemp');
  });
  it('a label fibre on the scan becomes the confirmed fibre (it is the latest)', () => {
    const c = confirmedForScan([{ field: 'fibre', aiValue: 'cotton', userValue: 'linen' }], scan({ fibreFinal: 'wool', fibreSource: 'label' }));
    expect(c.fibre).toBe('wool');
  });
  it('a vision fibre on the scan is not a confirmation', () => {
    expect(confirmedForScan([], scan({ fibreFinal: 'cotton', fibreSource: 'vision' })).fibre).toBeUndefined();
  });
});
