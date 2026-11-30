/**
 * One-off, once the version that reads ai-images is deployed: moves Concept images (AI-made) out of the
 * user-photo bucket into ai-images, under the same `<userId>/concept-...png` name, so every stored path stays
 * valid. Run it after the deploy, not before: the older version reads Concepts from the photo bucket. Files
 * already copied ahead of the deploy are finished by removing the leftover original.
 *   npm run move:ai-images            dry run: lists what would move
 *   npm run move:ai-images -- --apply move them
 * Safe to run again: files already moved are no longer in the photo bucket.
 */
import { adminClient } from '@/lib/db/admin';
import { AI_BUCKET, PHOTO_BUCKET, isAiImagePath } from '@/lib/db/buckets';

const PAGE = 100;

async function list(prefix: string): Promise<{ name: string; id: string | null }[]> {
  const out: { name: string; id: string | null }[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await adminClient().storage.from(PHOTO_BUCKET).list(prefix, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`list ${prefix || '/'} failed: ${error.message}`);
    out.push(...(data ?? []).map((d) => ({ name: d.name, id: d.id })));
    if ((data ?? []).length < PAGE) return out;
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const storage = adminClient().storage.from(PHOTO_BUCKET);
  const folders = (await list('')).filter((e) => e.id === null).map((e) => e.name); // id null = folder
  const paths: string[] = [];
  for (const f of folders) {
    for (const e of await list(f)) if (e.id !== null && isAiImagePath(e.name)) paths.push(`${f}/${e.name}`);
  }
  console.log(`${paths.length} Concept image(s) in ${PHOTO_BUCKET}${apply ? '' : ' (dry run; pass --apply to move)'}`);
  let moved = 0;
  for (const p of paths) {
    if (!apply) { console.log(`  would move ${p}`); continue; }
    const { error } = await storage.move(p, p, { destinationBucket: AI_BUCKET });
    if (!error) { moved++; continue; }
    // Already copied into ai-images (copied ahead of the deploy so the old version kept working): the
    // copy is the file now, so the leftover in the photo bucket is removed to finish the move.
    if (/exist/i.test(error.message)) {
      const { error: rmError } = await storage.remove([p]);
      if (rmError) console.warn(`  ${p}: ${rmError.message}`);
      else moved++;
    } else {
      console.warn(`  ${p}: ${error.message}`);
    }
  }
  if (apply) console.log(`Moved ${moved} of ${paths.length} to ${AI_BUCKET}.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
