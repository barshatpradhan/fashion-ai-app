import type { VisionResult } from '@/lib/ai/visionSchema';
import type { CareLabel, GuideBody } from '@/lib/ai/prompts';
import type { Provider } from '@/lib/ai/models';
import type { KbEntry, Garment, StyleProfile } from '@/lib/domain/types';

/**
 * Every AI job, one method each. AI_PROFILE picks the implementation (lib/ai/provider.ts), so routes and
 * services never care which AI answers. Both implementations share prompts and checks (lib/ai/prompts.ts).
 */
export interface AiProvider {
  readonly name: Provider;
  analyzeImage(jpeg: Uint8Array): Promise<VisionResult>;
  readCareLabel(jpeg: Uint8Array): Promise<CareLabel>;
  /** `garment`: the reviewed garment-knowledge entry for this type, if any (parts and construction only). */
  writeGuide(v: VisionResult, recipe: KbEntry, history: KbEntry[], garment?: KbEntry | null): Promise<GuideBody>;
  /** Raw looks; the caller validates them against the closet (validateLooks). */
  styleLooks(closet: Garment[], profile: StyleProfile, occasion?: string): Promise<unknown>;
  /** Edit the user's photo into the Concept (keeps their fabric, colour and print). */
  conceptImage(v: VisionResult, recipe: KbEntry, photo: Uint8Array): Promise<Uint8Array>;
  /**
   * Masked editing (owner, 2026-12-01): edit the garment square only where the mask is transparent, for a recipe that
   * changes one part (`area`). Optional: a provider without it gets the whole-garment Concept.
   */
  conceptImageMasked?(v: VisionResult, recipe: KbEntry, squarePng: Uint8Array, maskPng: Uint8Array, area: string): Promise<Uint8Array>;
  /** Draw the Concept from the scan's description when no photo is left. */
  conceptImageFromText(v: VisionResult, recipe: KbEntry): Promise<Uint8Array>;
}
