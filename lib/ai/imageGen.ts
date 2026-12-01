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

/**
 * Masked editing (owner, 2026-12-01): the Concept as a small edit of the garment's cut-out, only the part the recipe
 * names redrawn (lib/ai/maskedConcept.ts). Null when the provider cannot edit with a mask, fal is not set up, or the
 * part is not found: the caller then draws the whole Concept.
 */
export async function generateMaskedConcept(v: VisionResult, recipe: KbEntry, cutout: Uint8Array): Promise<Uint8Array | null> {
  const p = aiProvider();
  const key = (process.env.FAL_KEY ?? '').trim();
  if (!p.conceptImageMasked || !key || !recipe.editArea) return null;
  const { maskedConcept } = await import('@/lib/ai/maskedConcept');
  const { segmentPartMask } = await import('@/lib/ai/garmentSegment');
  const { CANVAS } = await import('@/lib/ai/conceptMask');
  return maskedConcept(cutout, v, recipe, {
    findPart: (png, prompt) => segmentPartMask(png, prompt, CANVAS, { key }),
    edit: (square, mask) => p.conceptImageMasked!(v, recipe, square, mask, recipe.editArea!),
  });
}
