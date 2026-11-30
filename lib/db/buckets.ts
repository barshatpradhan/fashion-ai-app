/**
 * Two private buckets, so user content and AI output never mix:
 *   garments   photos and cut-outs the user uploaded (users write their own folder)
 *   ai-images  Concept images an AI made (only the server writes; users read their own folder)
 * Both use `<userId>/...` paths. A Concept file is named `concept-<scanId>-<recipeId>.png`, so the
 * path alone says which bucket it is in.
 */
export const PHOTO_BUCKET = 'garments';
export const AI_BUCKET = 'ai-images';

export const conceptPath = (userId: string, scanId: string, recipeId: string) => `${userId}/concept-${scanId}-${recipeId}.png`;

export function isAiImagePath(path: string): boolean {
  return (path.split('/').pop() ?? '').startsWith('concept-');
}

export const bucketFor = (path: string) => (isAiImagePath(path) ? AI_BUCKET : PHOTO_BUCKET);

/** Paths grouped by bucket, so each storage call goes to the right one. */
export function byBucket(paths: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of paths) {
    const b = bucketFor(p);
    out.set(b, [...(out.get(b) ?? []), p]);
  }
  return out;
}
