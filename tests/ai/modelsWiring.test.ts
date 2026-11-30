import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  geminiGen: vi.fn(),
  edit: vi.fn(),
  generate: vi.fn(),
  create: vi.fn(),
  env: { OPENAI_API_KEY: 'o', GEMINI_API_KEY: 'g', AI_TIMEOUT_MS: 20000 } as Record<string, string | number>,
}));
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models = { generateContent: h.geminiGen }; } }));
vi.mock('openai', () => ({
  default: class { images = { generate: h.generate, edit: h.edit }; responses = { create: h.create }; },
  toFile: async (_d: Uint8Array, name: string, opts: { type: string }) => ({ name, type: opts.type }),
}));
vi.mock('@/lib/env', () => ({ getEnv: () => h.env, getEnvFor: () => h.env, requireAiKey: (k: string) => h.env[k] }));

import { analyzeImage } from '@/lib/ai/vision';
import { writeGuide } from '@/lib/ai/writer';
import { generateConceptImage } from '@/lib/ai/imageGen';
import type { VisionResult } from '@/lib/ai/visionSchema';
import { PROFILES } from '@/lib/ai/models';
import type { KbEntry } from '@/lib/domain/types';

const vision = {
  is_garment: true, garment_type: 'shirt', category: 'top', parts: {}, pattern: 'solid', colors: [],
  fabric_guess: { value: 'cotton', confidence: 0.9, alternatives: [] }, condition_notes: '', visible_techniques: [], tags: [], named_styles: [],
} as unknown as VisionResult;
const recipe: KbEntry = { id: 'r', kind: 'redesign', title: 'Crop', body: 'b', tags: [], status: 'reviewed' };
const b64 = Buffer.from([1]).toString('base64');
const saved = { ...process.env };

beforeEach(() => {
  h.geminiGen.mockReset(); h.edit.mockReset(); h.generate.mockReset(); h.create.mockReset();
  h.create.mockImplementation(async (p: { text: { format: { name: string } } }) => ({ status: 'completed', output_text: JSON.stringify(
    p.text.format.name === 'garment_reading' ? { ...vision, parts: [] } : { steps: ['a'], tools: [], historyRefs: [] }) }));
  h.geminiGen.mockImplementation(async (p: { config?: { responseMimeType?: string } }) =>
    ({ text: p.config?.responseMimeType ? JSON.stringify({ ...vision, steps: ['a'], tools: [], historyRefs: [] }) : '' }));
  h.edit.mockResolvedValue({ data: [{ b64_json: b64 }] });
});
afterEach(() => { process.env = { ...saved }; });

describe('AI_PROFILE reaches every AI call', () => {
  it('prod (default): every call goes to OpenAI with the prod models; Gemini is never called', async () => {
    delete process.env.AI_PROFILE;
    await analyzeImage(new Uint8Array([1]));
    await writeGuide(vision, recipe, []);
    await generateConceptImage(vision, recipe, new Uint8Array([9]));
    const [scan, guide] = h.create.mock.calls.map((c) => c[0]);
    expect(scan.model).toBe(PROFILES.prod.openaiVision);
    expect(guide.model).toBe(PROFILES.prod.openaiGuide);
    expect(h.edit.mock.calls[0][0]).toMatchObject({ model: PROFILES.prod.openaiImageEdit, quality: 'medium' });
    expect(h.geminiGen).not.toHaveBeenCalled();
  });

  it('dev: every call goes to Gemini (flash-lite, without the thinking setting it rejects); OpenAI is never called', async () => {
    process.env.AI_PROFILE = 'dev';
    h.geminiGen.mockImplementation(async (p: { config?: { responseMimeType?: string } }) => (p.config?.responseMimeType
      ? { text: JSON.stringify({ ...vision, steps: ['a'], tools: [], historyRefs: [] }) }
      : { candidates: [{ content: { parts: [{ inlineData: { data: b64 } }] } }] }));
    await analyzeImage(new Uint8Array([1]));
    await writeGuide(vision, recipe, []);
    await generateConceptImage(vision, recipe, new Uint8Array([9]));
    const [scan, guide, image] = h.geminiGen.mock.calls.map((c) => c[0]);
    expect(scan.model).toBe('gemini-3.5-flash-lite');
    expect(scan.config.thinkingConfig).toBeUndefined();
    expect(guide.model).toBe('gemini-3.5-flash-lite');
    expect(image.model).toBe('gemini-2.5-flash-image');
    expect(h.create).not.toHaveBeenCalled();
    expect(h.edit).not.toHaveBeenCalled();
  });

  it('a single model line in .env overrides the profile', async () => {
    process.env.AI_PROFILE = 'prod';
    process.env.OPENAI_IMAGE_EDIT_MODEL = 'gpt-image-2';
    process.env.OPENAI_GUIDE_MODEL = 'gpt-5.4-mini';
    await generateConceptImage(vision, recipe, new Uint8Array([9]));
    await writeGuide(vision, recipe, []);
    expect(h.edit.mock.calls[0][0].model).toBe('gpt-image-2');
    expect(h.create.mock.calls[0][0].model).toBe('gpt-5.4-mini');
  });
});
