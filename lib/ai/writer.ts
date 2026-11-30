import { aiProvider } from '@/lib/ai/provider';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { GuideBody } from '@/lib/ai/prompts';
import type { KbEntry, Garment, StyleProfile } from '@/lib/domain/types';

/** The redesign guide for a garment, from ONLY the given recipe, history and garment-knowledge entries. */
export function writeGuide(v: VisionResult, recipe: KbEntry, history: KbEntry[], garment: KbEntry | null = null): Promise<GuideBody> {
  return aiProvider().writeGuide(v, recipe, history, garment);
}

/** "Style me" Looks. Returns raw JSON; the caller validates it against the closet (validateLooks). */
export function styleLooks(closet: Garment[], profile: StyleProfile, occasion?: string): Promise<unknown> {
  return aiProvider().styleLooks(closet, profile, occasion);
}
