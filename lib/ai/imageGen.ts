import { aiProvider } from '@/lib/ai/provider';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';

/**
 * The Concept image: this garment after the recipe. With the scan photo the provider edits the real
 * garment (one call); without it (images deleted) it draws from the scan's description.
 * The AI_PROFILE's provider answers (prod: OpenAI, dev: Gemini). The UI always badges it as a Concept.
 */
export function generateConceptImage(v: VisionResult, recipe: KbEntry, photo: Uint8Array | null = null): Promise<Uint8Array> {
  const p = aiProvider();
  return photo ? p.conceptImage(v, recipe, photo) : p.conceptImageFromText(v, recipe);
}
