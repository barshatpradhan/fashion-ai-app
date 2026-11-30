/**
 * Marks one knowledge-base row reviewed, whatever its kind:
 *   npm run kb:review -- <slug> "<reviewer name>"
 * Re-checks the stored row first (lib/kb/review.ts): history needs two independent http(s) sources and its
 * Named Style; recipes need steps and a difficulty. Open every source link yourself before reviewing.
 */
import { adminClient } from '@/lib/db/admin';
import { KB_SELECT, toKbEntry } from '@/lib/kb/entries';
import { reviewBlocker } from '@/lib/kb/review';

async function main() {
  const [slug, reviewer] = process.argv.slice(2);
  if (!slug || !reviewer?.trim()) throw new Error('Usage: npm run kb:review -- <slug> "<reviewer name>"');
  const db = adminClient();
  const { data, error } = await db.from('kb_items').select(KB_SELECT).eq('slug', slug).maybeSingle();
  if (error) throw new Error(error.message);
  const blocker = reviewBlocker(data ? toKbEntry(data as Record<string, unknown>) : null);
  if (blocker) throw new Error(`Refusing to review "${slug}": ${blocker}`);
  const { error: upErr } = await db.from('kb_items')
    .update({ status: 'reviewed', reviewed_by: reviewer.trim(), reviewed_at: new Date().toISOString() }).eq('slug', slug);
  if (upErr) throw new Error(upErr.message);
  console.log(`"${slug}" (${(data as { kind: string }).kind}) marked reviewed by ${reviewer.trim()}.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
