import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createOpenAiProvider, type OpenAiLike } from '@/lib/ai/providers/openai';
import { resolveModels } from '@/lib/ai/models';
import { OPENAI_VISION_SCHEMA } from '@/lib/ai/schemas';
import { AiBadOutputError, AiRateLimitError, AiTimeoutError } from '@/lib/ai/errors';
import { validateLooks } from '@/lib/domain/outfits';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { Garment, KbEntry } from '@/lib/domain/types';

const models = resolveModels({ AI_PROFILE: 'prod' });
const create = vi.fn();
const edit = vi.fn();
const generate = vi.fn();
const client: OpenAiLike = { responses: { create }, images: { edit, generate } } as unknown as OpenAiLike;
const ai = createOpenAiProvider({ client: () => client, models: () => models });

/** What the model sends back for the strict schema: parts as a list (strict mode has no free-form maps). */
const openaiVision = {
  is_garment: true, image_quality: 'clear', garment_type: 'shirt', category: 'top',
  parts: [{ part: 'collar', description: 'point collar' }], pattern: 'stripes',
  colors: [{ name: 'navy', hex: '#001f3f' }],
  fabric_guess: { value: 'cotton', confidence: 0.8, alternatives: [] },
  condition_notes: '', visible_techniques: [], tags: ['stripes'], named_styles: [{ style: 'breton-stripe', confidence: 0.7 }],
};
const answer = (obj: unknown) => ({ status: 'completed', output_text: JSON.stringify(obj) });
const vision = { ...openaiVision, parts: { collar: 'point collar' } } as unknown as VisionResult;
const recipe: KbEntry = { id: 'r1', kind: 'redesign', title: 'Crop it', body: 'b', tags: [], status: 'reviewed' };
const hist: KbEntry = { id: 'h1', kind: 'history', title: 'Stripes', body: 'b', tags: [], status: 'reviewed' };
const jpeg = new Uint8Array([0xff, 0xd8, 1, 2]);
const g = (id: string): Garment => ({ id, name: id, category: 'clothing', status: 'active', isUpcycled: false, tags: [], cutoutPath: '', imageKind: 'photo' });

beforeEach(() => { create.mockReset(); edit.mockReset(); generate.mockReset(); });

describe('OpenAI provider: JSON jobs use strict structured outputs', () => {
  it('analyzeImage: vision model, strict schema, the photo as base64 data (no URL), low effort', async () => {
    create.mockResolvedValue(answer(openaiVision));
    const v = await ai.analyzeImage(jpeg);
    expect(v.parts).toEqual({ collar: 'point collar' });
    expect(v.fabric_guess.value).toBe('cotton');
    const req = create.mock.calls[0][0];
    expect(req.model).toBe(models.openaiVision);
    expect(req.text.format).toMatchObject({ type: 'json_schema', strict: true, schema: OPENAI_VISION_SCHEMA });
    expect(req.reasoning).toEqual({ effort: models.openaiEffort.vision });
    const image = req.input[0].content.find((c: { type: string }) => c.type === 'input_image');
    expect(image.image_url).toBe(`data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`);
  });

  it('the strict vision schema closes every object (strict mode requires it)', () => {
    const open: string[] = [];
    const walk = (s: Record<string, unknown>, path: string) => {
      if (s.type === 'object' && s.additionalProperties !== false) open.push(path);
      if (s.type === 'object') {
        const props = (s.properties ?? {}) as Record<string, Record<string, unknown>>;
        expect(new Set(s.required as string[])).toEqual(new Set(Object.keys(props)));
        for (const [k, v] of Object.entries(props)) walk(v, `${path}.${k}`);
      }
      if (s.items) walk(s.items as Record<string, unknown>, `${path}[]`);
    };
    walk(OPENAI_VISION_SCHEMA as unknown as Record<string, unknown>, '$');
    expect(open).toEqual([]);
  });

  it('readCareLabel: label model; the composition, with off-list fibres kept but not listed', async () => {
    create.mockResolvedValue(answer({ is_label: true, composition: [{ fibre: 'cotton', percent: 100 }], text: '100% COTTON' }));
    expect(await ai.readCareLabel(jpeg)).toEqual({ isLabel: true, composition: [{ fibre: 'cotton', percent: 100, listed: true }], text: '100% COTTON' });
    expect(create.mock.calls[0][0].model).toBe(models.openaiLabel);
    create.mockResolvedValue(answer({ is_label: true, composition: [{ fibre: 'unobtainium', percent: 100 }], text: 'x' }));
    expect((await ai.readCareLabel(jpeg)).composition[0].listed).toBe(false);
  });

  it('writeGuide: guide model; history refs outside the given entries are dropped', async () => {
    create.mockResolvedValue(answer({ steps: ['Cut'], tools: ['scissors'], historyRefs: ['h1', 'made-up'] }));
    expect(await ai.writeGuide(vision, recipe, [hist])).toEqual({ steps: ['Cut'], tools: ['scissors'], historyRefs: ['h1'] });
    expect(create.mock.calls[0][0].model).toBe(models.openaiGuide);
  });

  it('styleLooks: stylist model; the schema only allows ids from the closet', async () => {
    create.mockResolvedValue(answer({ looks: [{ name: 'A', garmentIds: ['a', 'b'], reason: 'r' }] }));
    await ai.styleLooks([g('a'), g('b')], { styles: [], avoidColors: [], occasions: [], climate: 'mild' }, 'work');
    const req = create.mock.calls[0][0];
    expect(req.model).toBe(models.openaiStylist);
    expect(req.text.format.schema.properties.looks.items.properties.garmentIds.items.enum).toEqual(['a', 'b']);
  });

  it('styleLooks answers naming a garment outside the closet are rejected', async () => {
    create.mockResolvedValue(answer({ looks: [{ name: 'A', garmentIds: ['a', 'not-mine'], reason: 'r' }] }));
    const raw = await ai.styleLooks([g('a'), g('b')], { styles: [], avoidColors: [], occasions: [], climate: 'mild' });
    expect(validateLooks(raw, [g('a'), g('b')])).toEqual([]);
  });
});

describe('OpenAI provider: errors', () => {
  it('bad JSON, a refusal or a cut-off answer is AiBadOutputError', async () => {
    create.mockResolvedValue({ status: 'completed', output_text: '{nope' });
    await expect(ai.analyzeImage(jpeg)).rejects.toBeInstanceOf(AiBadOutputError);
    create.mockResolvedValue({ status: 'incomplete', output_text: '' });
    await expect(ai.writeGuide(vision, recipe, [])).rejects.toBeInstanceOf(AiBadOutputError);
    create.mockResolvedValue({ status: 'completed', output_text: '', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] });
    await expect(ai.readCareLabel(jpeg)).rejects.toBeInstanceOf(AiBadOutputError);
  });

  it('a strict answer that still fails our zod check is AiBadOutputError', async () => {
    create.mockResolvedValue(answer({ ...openaiVision, is_garment: 'maybe' }));
    await expect(ai.analyzeImage(jpeg)).rejects.toBeInstanceOf(AiBadOutputError);
  });

  it('rate limit / overload is busy; an SDK timeout is AiTimeoutError', async () => {
    create.mockRejectedValue(Object.assign(new Error('Rate limit'), { status: 429 }));
    await expect(ai.analyzeImage(jpeg)).rejects.toBeInstanceOf(AiRateLimitError);
    create.mockRejectedValue(Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' }));
    await expect(ai.analyzeImage(jpeg)).rejects.toBeInstanceOf(AiTimeoutError);
  });
});

describe('OpenAI provider: Concept images', () => {
  const b64 = Buffer.from([7, 7]).toString('base64');

  it('conceptImage edits the photo with the edit model at the profile quality', async () => {
    edit.mockResolvedValue({ data: [{ b64_json: b64 }] });
    expect(await ai.conceptImage(vision, recipe, jpeg)).toEqual(new Uint8Array([7, 7]));
    expect(edit.mock.calls[0][0]).toMatchObject({ model: models.openaiImageEdit, quality: models.imageQuality });
  });

  it('a photo the edit endpoint refuses (400) is drawn from text instead', async () => {
    edit.mockRejectedValue(Object.assign(new Error('bad image'), { status: 400 }));
    generate.mockResolvedValue({ data: [{ b64_json: b64 }] });
    expect(await ai.conceptImage(vision, recipe, jpeg)).toEqual(new Uint8Array([7, 7]));
    expect(generate.mock.calls[0][0].model).toBe(models.openaiImageText);
  });

  it('conceptImageFromText uses the text model; no image is AiBadOutputError', async () => {
    generate.mockResolvedValue({ data: [{}] });
    await expect(ai.conceptImageFromText(vision, recipe)).rejects.toBeInstanceOf(AiBadOutputError);
    expect(generate.mock.calls[0][0].model).toBe(models.openaiImageText);
  });
});
