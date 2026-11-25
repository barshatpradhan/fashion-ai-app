import { describe, it, expect } from 'vitest';
import { resolveModels, PROFILES } from '@/lib/ai/models';

describe('resolveModels (AI_PROFILE in .env)', () => {
  it('defaults to prod: the models the app was verified with', () => {
    expect(resolveModels({})).toEqual({ profile: 'prod', ...PROFILES.prod });
    expect(PROFILES.prod).toEqual({
      geminiVision: 'gemini-3.5-flash', geminiText: 'gemini-3.5-flash', geminiThinkingOff: true,
      geminiImage: 'gemini-2.5-flash-image',
      openaiImageEdit: 'gpt-image-1.5', openaiImageText: 'gpt-image-2', imageQuality: 'medium',
    });
  });

  it('dev: cheaper models and low-quality images', () => {
    const m = resolveModels({ AI_PROFILE: 'dev' });
    expect(m.profile).toBe('dev');
    expect(m.geminiVision).toBe('gemini-3.5-flash-lite');
    expect(m.geminiText).toBe('gemini-3.5-flash-lite');
    // flash-lite rejects thinkingConfig (400 INVALID_ARGUMENT, checked live 2026-11-24).
    expect(m.geminiThinkingOff).toBe(false);
    expect(m.imageQuality).toBe('low');
  });

  it('accepts any case and spaces', () => {
    expect(resolveModels({ AI_PROFILE: ' DEV ' }).profile).toBe('dev');
  });

  it('a model set on its own line in .env wins over the profile', () => {
    const m = resolveModels({ AI_PROFILE: 'dev', OPENAI_IMAGE_EDIT_MODEL: 'gpt-image-2', IMAGE_QUALITY: 'high', GEMINI_VISION_MODEL: 'gemini-3.8-flash' });
    expect(m.openaiImageEdit).toBe('gpt-image-2');
    expect(m.imageQuality).toBe('high');
    expect(m.geminiVision).toBe('gemini-3.8-flash');
    expect(m.geminiText).toBe('gemini-3.5-flash-lite');
  });

  it('empty override lines are ignored', () => {
    expect(resolveModels({ AI_PROFILE: 'prod', GEMINI_TEXT_MODEL: '' }).geminiText).toBe('gemini-3.5-flash');
  });

  it('an unknown profile or quality is a clear error, not a silent default', () => {
    expect(() => resolveModels({ AI_PROFILE: 'staging' })).toThrow(/AI_PROFILE must be dev or prod/);
    expect(() => resolveModels({ IMAGE_QUALITY: 'ultra' })).toThrow(/IMAGE_QUALITY must be low, medium or high/);
  });
});
