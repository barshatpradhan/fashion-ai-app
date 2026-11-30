import { aiModels } from '@/lib/ai/models';
import { geminiProvider } from '@/lib/ai/providers/gemini';
import { openaiProvider } from '@/lib/ai/providers/openai';
import type { AiProvider } from '@/lib/ai/providers/types';

/** The provider for the current AI_PROFILE: prod -> OpenAI, dev -> Gemini. Read on every call. */
export function aiProvider(): AiProvider {
  return aiModels().provider === 'openai' ? openaiProvider : geminiProvider;
}
