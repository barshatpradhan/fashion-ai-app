/**
 * Draws the front-facing pair (lib/ai/shoeFront.ts) for shoes already in closets that have none yet (owner,
 * 2026-12-01: "the shoe should face front all together"). New shoes get theirs when added.
 *   npm run shoes:fronts -- --dry-run     list what would be drawn
 *   npm run shoes:fronts                  draw them (~$0.05 each, once)
 */
import { randomUUID } from 'node:crypto';
import { adminClient } from '@/lib/db/admin';
import { PHOTO_BUCKET } from '@/lib/db/buckets';
import { knownSlotFor } from '@/lib/domain/slots';
import { defaultShoeFront } from '@/lib/ai/shoeFront';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const db = adminClient();
  const { data, error } = await db.from('garments').select('id, user_id, category, name, tags, cutout_path, front_path')
    .is('front_path', null).not('cutout_path', 'is', null);
  if (error) throw new Error(error.message);
  const shoes = (data ?? []).filter((g) =>
    knownSlotFor(g.category as 'clothing' | 'accessory', `${g.name ?? ''} ${((g.tags as string[] | null) ?? []).join(' ')}`) === 'shoes');
  console.log(`${shoes.length} shoe piece(s) without a front view.`);
  if (dryRun || !shoes.length) return;
  const draw = await defaultShoeFront();
  if (!draw) throw new Error('FAL_KEY and OPENAI_API_KEY are both needed');
  for (const g of shoes) {
    const file = await db.storage.from(PHOTO_BUCKET).download(g.cutout_path as string);
    if (!file.data) { console.log(`  ${g.id}: cut-out missing, skipped`); continue; }
    const png = await draw(new Uint8Array(await file.data.arrayBuffer()));
    if (!png) { console.log(`  ${g.id} (${g.name}): could not draw, skipped`); continue; }
    const path = `${g.user_id}/${randomUUID()}-front.png`;
    const up = await db.storage.from(PHOTO_BUCKET).upload(path, png, { contentType: 'image/png', upsert: false });
    if (up.error) { console.log(`  ${g.id}: upload failed: ${up.error.message}`); continue; }
    const { error: e } = await db.from('garments').update({ front_path: path }).eq('id', g.id).is('front_path', null);
    console.log(e ? `  ${g.id}: ${e.message}` : `  ${g.id} (${g.name}): ${path}`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
