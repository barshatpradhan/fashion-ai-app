import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/db/admin', () => ({ adminClient: vi.fn() }));

import { aiProvider } from '@/lib/ai/provider';
import { withGuard, setDemoCacheStore, type DemoCacheStore } from '@/lib/ai/guard';
import { mapSdkError, AiRateLimitError, AiTimeoutError } from '@/lib/ai/errors';

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; setDemoCacheStore(null); });

describe('the profile picks the provider', () => {
  it('prod -> openai, dev -> gemini', () => {
    process.env.AI_PROFILE = 'prod';
    expect(aiProvider().name).toBe('openai');
    process.env.AI_PROFILE = 'dev';
    expect(aiProvider().name).toBe('gemini');
  });
});

describe('demo cache keys include the provider, so dev and prod answers never mix', () => {
  let keys: string[];
  beforeEach(() => {
    keys = [];
    const store: DemoCacheStore = { get: async (k) => { keys.push(`get:${k}`); return null; }, set: async (k) => { keys.push(`set:${k}`); } };
    setDemoCacheStore(store);
  });

  it('same call, different profiles, different keys', async () => {
    process.env.AI_PROFILE = 'prod';
    await withGuard('scan:abc', async () => 1, { timeoutMs: 1000, demo: true });
    process.env.AI_PROFILE = 'dev';
    await withGuard('scan:abc', async () => 1, { timeoutMs: 1000, demo: true });
    expect(keys).toEqual(['set:openai:scan:abc', 'set:gemini:scan:abc']);
  });

  it('the fallback read uses the same provider key', async () => {
    process.env.AI_PROFILE = 'dev';
    await expect(withGuard('k', async () => { throw new Error('down'); }, { timeoutMs: 1000, demo: true })).rejects.toThrow('down');
    expect(keys).toEqual(['get:gemini:k']);
  });
});

describe('mapSdkError covers OpenAI SDK errors', () => {
  it('429 and 5xx overload are busy; timeouts are AiTimeoutError; 400 passes through', () => {
    expect(mapSdkError({ status: 429, name: 'RateLimitError' })).toBeInstanceOf(AiRateLimitError);
    expect(mapSdkError({ status: 500, name: 'InternalServerError' })).toBeInstanceOf(AiRateLimitError);
    expect(mapSdkError({ status: 502 })).toBeInstanceOf(AiRateLimitError);
    expect(mapSdkError({ name: 'APIConnectionTimeoutError', message: 'Request timed out.' })).toBeInstanceOf(AiTimeoutError);
    const bad = { status: 400, message: 'invalid' };
    expect(mapSdkError(bad)).toBe(bad);
  });
});
