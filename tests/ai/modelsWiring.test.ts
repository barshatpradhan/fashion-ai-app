import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  geminiGen: vi.fn(),
  edit: vi.fn(),
  generate: vi.fn(),
  env: { IMAGE_PROVIDER: 'openai' as const, OPENAI_API_KEY: 'o', GEMINI_API_KEY: 'g', AI_TIMEOUT_MS: 20000 },
}));
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models = { generateContent: h.geminiGen }; } }));
vi.mock('openai', () => ({
  default: class { images = { generate: h.generate, edit: h.edit }; },
  toFile: async (_d: Uint8Array, name: string, opts: { type: string }) => ({ name, type: opts.type }),
}));
vi.mock('@/lib/env', () => ({ getEnv: () => h.env, getEnvFor: () => h.env }));

import { analyzeImage } from '@/lib/ai/vision';
import { writeGuide } from '@/lib/ai/writer';
import { generateConceptImage } from '@/lib/ai/imageGen';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';

const vision = {
  is_garment: true, garment_type: 'shirt', category: 'top', parts: {}, pattern: 'solid', colors: [],
  fabric_guess: { value: 'cotton', confidence: 0.9, alternatives: [] }, condition_notes: '', visible_techniques: [], tags: [], named_styles: [],
} as unknown as VisionResult;
const recipe: KbEntry = { id: 'r', kind: 'redesign', title: 'Crop', body: 'b', tags: [], status: 'reviewed' };
const b64 = Buffer.from([1]).toString('base64');
const saved = { ...process.env };

beforeEach(() => {
  h.geminiGen.mockReset(); h.edit.mockReset(); h.generate.mockReset();
  h.geminiGen.mockImplementation(async (p: { config?: { responseMimeType?: string } }) =>
    ({ text: p.config?.responseMimeType ? JSON.stringify({ ...vision, steps: ['a'], tools: [], historyRefs: [] }) : '' }));
  h.edit.mockResolvedValue({ data: [{ b64_json: b64 }] });
});
afterEach(() => { process.env = { ...saved }; });

describe('AI_PROFILE reaches every AI call', () => {
  it('prod (default): flash with thinking off, medium images', async () => {
    delete process.env.AI_PROFILE;
    await analyzeImage(new Uint8Array([1]));
    await writeGuide(vision, recipe, []);
    await generateConceptImage(vision, recipe, new Uint8Array([9]));
    const [scan, guide] = h.geminiGen.mock.calls.map((c) => c[0]);
    expect(scan).toMatchObject({ model: 'gemini-3.5-flash', config: { thinkingConfig: { thinkingBudget: 0 } } });
    expect(guide).toMatchObject({ model: 'gemini-3.5-flash', config: { thinkingConfig: { thinkingBudget: 0 } } });
    expect(h.edit.mock.calls[0][0]).toMatchObject({ model: 'gpt-image-1.5', quality: 'medium' });
  });

  it('dev: flash-lite without the thinking setting it rejects, low-quality images', async () => {
    process.env.AI_PROFILE = 'dev';
    await analyzeImage(new Uint8Array([1]));
    await writeGuide(vision, recipe, []);
    await generateConceptImage(vision, recipe, new Uint8Array([9]));
    const [scan, guide] = h.geminiGen.mock.calls.map((c) => c[0]);
    expect(scan.model).toBe('gemini-3.5-flash-lite');
    expect(scan.config.thinkingConfig).toBeUndefined();
    expect(guide.model).toBe('gemini-3.5-flash-lite');
    expect(guide.config.thinkingConfig).toBeUndefined();
    expect(h.edit.mock.calls[0][0]).toMatchObject({ model: 'gpt-image-1.5', quality: 'low' });
  });

  it('a single model line in .env overrides the profile', async () => {
    process.env.AI_PROFILE = 'dev';
    process.env.OPENAI_IMAGE_EDIT_MODEL = 'gpt-image-2';
    await generateConceptImage(vision, recipe, new Uint8Array([9]));
    expect(h.edit.mock.calls[0][0].model).toBe('gpt-image-2');
  });
});
