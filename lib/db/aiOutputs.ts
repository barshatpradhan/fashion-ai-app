/**
 * AI output is stored apart from user data, in public.ai_outputs (see 0011_ai_outputs.sql): one row per
 * result, with provider, model and version. scans.vision_output_id and guides.guide_output_id /
 * image_output_id point at the current one. These helpers select and read those links with PostgREST
 * embedding; safe for both server and browser code.
 */
import type { VisionResult } from '@/lib/ai/visionSchema';

/** Select with a scans row: the AI's garment reading. */
export const VISION_EMBED = 'vision:ai_outputs!scans_vision_output_id_fkey(output)';
/** Select with a guides row: the current guide text and Concept image. */
export const GUIDE_EMBED =
  'text:ai_outputs!guides_guide_output_id_fkey(output), image:ai_outputs!guides_image_output_id_fkey(image_path, provider, version)';

type Embedded<T> = T | T[] | null | undefined;
const one = <T>(v: Embedded<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export function embeddedVision(row: unknown): VisionResult | null {
  const v = one((row as { vision?: Embedded<{ output?: unknown }> } | null)?.vision);
  return (v?.output as VisionResult | undefined) ?? null;
}

export function embeddedGuideText<T>(row: unknown): T | null {
  const t = one((row as { text?: Embedded<{ output?: unknown }> } | null)?.text);
  return (t?.output as T | undefined) ?? null;
}

/** The Concept image path and its "provider:version" label (as runRender compares it). */
export function embeddedConcept(row: unknown): { path: string; provider: string } | null {
  const i = one((row as { image?: Embedded<{ image_path?: string | null; provider?: string; version?: string | null }> } | null)?.image);
  if (!i?.image_path) return null;
  return { path: i.image_path, provider: i.version ? `${i.provider}:${i.version}` : String(i.provider ?? '') };
}
