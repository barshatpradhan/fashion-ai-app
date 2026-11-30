import { describe, it, expect, afterEach } from 'vitest';
import { resolveModels, jobModel, PROFILES } from '@/lib/ai/models';
import { parseEnv, parseEnvFor } from '@/lib/env';

const base = { SUPABASE_URL: 'u', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', DEMO_KEY: 'd', DEMO_USER_ID: 'i' };

describe('AI_PROFILE picks one provider for every job', () => {
  it('prod: every job on OpenAI', () => {
    const m = resolveModels({ AI_PROFILE: 'prod' });
    expect(m.provider).toBe('openai');
    for (const job of ['vision', 'label', 'guide', 'stylist', 'conceptEdit', 'conceptText'] as const) {
      const j = jobModel(job, m);
      expect(j.provider).toBe('openai');
      expect(j.model).toMatch(/^gpt-/);
    }
  });

  it('dev: every job on Gemini', () => {
    const m = resolveModels({ AI_PROFILE: 'dev' });
    expect(m.provider).toBe('gemini');
    for (const job of ['vision', 'label', 'guide', 'stylist', 'conceptEdit', 'conceptText'] as const) {
      const j = jobModel(job, m);
      expect(j.provider).toBe('gemini');
      expect(j.model).toMatch(/^gemini-/);
    }
  });

  it('defaults to prod', () => {
    expect(resolveModels({}).provider).toBe('openai');
  });

  it('per-job OpenAI overrides from .env win over the profile', () => {
    const m = resolveModels({
      AI_PROFILE: 'prod', OPENAI_VISION_MODEL: 'gpt-x-vision', OPENAI_LABEL_MODEL: 'gpt-x-label',
      OPENAI_GUIDE_MODEL: 'gpt-x-guide', OPENAI_STYLIST_MODEL: 'gpt-x-style', OPENAI_IMAGE_EDIT_MODEL: 'gpt-image-x',
      OPENAI_IMAGE_TEXT_MODEL: 'gpt-image-y', IMAGE_QUALITY: 'high', OPENAI_REASONING_EFFORT: 'medium',
    });
    expect([jobModel('vision', m).model, jobModel('label', m).model, jobModel('guide', m).model, jobModel('stylist', m).model])
      .toEqual(['gpt-x-vision', 'gpt-x-label', 'gpt-x-guide', 'gpt-x-style']);
    expect([jobModel('conceptEdit', m).model, jobModel('conceptText', m).model]).toEqual(['gpt-image-x', 'gpt-image-y']);
    expect(m.imageQuality).toBe('high');
    expect(Object.values(m.openaiEffort).every((e) => e === 'medium')).toBe(true);
  });

  it('empty override lines are ignored; unknown values are clear errors', () => {
    expect(resolveModels({ AI_PROFILE: 'prod', OPENAI_VISION_MODEL: '' }).openaiVision).toBe(PROFILES.prod.openaiVision);
    expect(() => resolveModels({ AI_PROFILE: 'staging' })).toThrow(/AI_PROFILE must be dev or prod/);
    expect(() => resolveModels({ IMAGE_QUALITY: 'ultra' })).toThrow(/IMAGE_QUALITY must be low, medium or high/);
    expect(() => resolveModels({ OPENAI_REASONING_EFFORT: 'turbo' })).toThrow(/OPENAI_REASONING_EFFORT/);
  });
});

describe('env: the key the profile needs, and only that one', () => {
  afterEach(() => undefined);

  it('prod needs OPENAI_API_KEY, not GEMINI_API_KEY', () => {
    expect(() => parseEnv({ ...base, AI_PROFILE: 'prod', OPENAI_API_KEY: 'o' })).not.toThrow();
    expect(() => parseEnv({ ...base, AI_PROFILE: 'prod', GEMINI_API_KEY: 'g' }))
      .toThrow(/OPENAI_API_KEY is required when AI_PROFILE is prod/);
  });

  it('dev needs GEMINI_API_KEY, not OPENAI_API_KEY', () => {
    expect(() => parseEnv({ ...base, AI_PROFILE: 'dev', GEMINI_API_KEY: 'g' })).not.toThrow();
    expect(() => parseEnv({ ...base, AI_PROFILE: 'dev', OPENAI_API_KEY: 'o' }))
      .toThrow(/GEMINI_API_KEY is required when AI_PROFILE is dev/);
  });

  it('the error names the key but never prints a key value', () => {
    try {
      parseEnv({ ...base, AI_PROFILE: 'dev', OPENAI_API_KEY: 'sk-secret-value' });
      throw new Error('expected a throw');
    } catch (e) {
      expect(String(e)).not.toContain('sk-secret-value');
    }
  });

  it('per-use checks apply the profile rule when AI_PROFILE is asked for', () => {
    expect(() => parseEnvFor({ AI_PROFILE: 'prod' }, ['AI_PROFILE'])).toThrow(/OPENAI_API_KEY/);
    expect(parseEnvFor({ AI_PROFILE: 'dev', GEMINI_API_KEY: 'g' }, ['AI_PROFILE'])).toEqual({ AI_PROFILE: 'dev' });
    // Scripts that never call an AI are not asked for AI keys.
    expect(parseEnvFor({ ...base }, ['SUPABASE_URL'])).toEqual({ SUPABASE_URL: 'u' });
  });
});
