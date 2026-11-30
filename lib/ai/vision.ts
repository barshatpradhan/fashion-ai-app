import { aiProvider } from '@/lib/ai/provider';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { CareLabel } from '@/lib/ai/prompts';

export { VISION_PROMPT } from '@/lib/ai/prompts';

/** Reads a garment photo. The AI_PROFILE's provider answers (prod: OpenAI, dev: Gemini). */
export function analyzeImage(jpeg: Uint8Array): Promise<VisionResult> {
  return aiProvider().analyzeImage(jpeg);
}

/** Reads the fabric off a care label. */
export function readCareLabel(jpeg: Uint8Array): Promise<CareLabel> {
  return aiProvider().readCareLabel(jpeg);
}
