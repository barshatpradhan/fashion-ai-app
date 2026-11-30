import { describe, it, expect } from 'vitest';
import { resolveModels, PROFILES, thinkingOff } from '@/lib/ai/models';

// Which provider each profile uses, overrides and key rules: tests/ai/profile.test.ts.
describe('resolveModels (AI_PROFILE in .env)', () => {
  it('defaults to prod', () => {
    expect(resolveModels({})).toEqual({ profile: 'prod', ...PROFILES.prod });
  });

  it('dev: Gemini flash-lite for text and vision, low-quality images', () => {
    const m = resolveModels({ AI_PROFILE: 'dev' });
    expect(m.profile).toBe('dev');
    expect(m.geminiVision).toBe('gemini-3.5-flash-lite');
    expect(m.geminiText).toBe('gemini-3.5-flash-lite');
    expect(m.imageQuality).toBe('low');
  });

  it('accepts any case and spaces', () => {
    expect(resolveModels({ AI_PROFILE: ' DEV ' }).profile).toBe('dev');
  });

  it('a Gemini model set on its own line wins over the profile', () => {
    const m = resolveModels({ AI_PROFILE: 'dev', GEMINI_VISION_MODEL: 'gemini-3.8-flash' });
    expect(m.geminiVision).toBe('gemini-3.8-flash');
    expect(m.geminiText).toBe('gemini-3.5-flash-lite');
  });
});

describe('thinkingOff', () => {
  // flash-lite rejects thinkingConfig (400 INVALID_ARGUMENT, checked live 2026-11-24); flash accepts it, and
  // a scan drops from ~20 s to ~10 s without thinking.
  it('only for models that accept it', () => {
    expect(thinkingOff('gemini-3.5-flash-lite')).toEqual({});
    expect(thinkingOff('gemini-3.5-flash')).toEqual({ thinkingConfig: { thinkingBudget: 0 } });
  });
});
