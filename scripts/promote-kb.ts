/**
 * Turns a checked AI note (kb_ai_notes) into a content/kb CSV row, so it can be published like any other row:
 *   npm run kb:promote -- --list                      notes waiting, and whether the CSV already covers them
 *   npm run kb:promote -- <fabric|fibre|garment> <word> [--dry-run]
 * Only empty fields are filled; nothing a person wrote is overwritten. Then: open every source and check the text,
 * npm run kb:import, and npm run kb:review -- <id> "<your name>".
 */
import { join } from 'node:path';
import { adminClient } from '@/lib/db/admin';
import { readCsvFile, writeCsvFile, promoteNote } from '@/lib/kb/promote';
import { isKnowledgeSubject, type KnowledgeNote } from '@/lib/ai/knowledge';

const DIR = 'content/kb';
type Row = { subject_kind: KnowledgeNote['kind']; subject: string; note: Record<string, string>; sources: KnowledgeNote['sources']; model: string; created_at: string };

const toNote = (r: Row): KnowledgeNote => ({
  kind: r.subject_kind, word: r.subject, summary: r.note.summary ?? '', made: r.note.made ?? '', recognise: r.note.recognise ?? '',
  care: r.note.care ?? '', history: r.note.history ?? '', sources: r.sources ?? [], model: r.model,
});

async function main() {
  const args = process.argv.slice(2);
  const db = adminClient().from('kb_ai_notes');
  if (args[0] === '--list') {
    const { data, error } = await db.select('subject_kind, subject, note, sources, model, created_at').order('created_at');
    if (error) throw new Error(error.message);
    if (!data?.length) return console.log('No AI notes yet.');
    for (const r of data as Row[]) {
      console.log(`${r.subject_kind.padEnd(8)} ${r.subject.padEnd(16)} ${r.created_at.slice(0, 10)}  ${r.note.history ? `history + ${r.sources.length} sources` : 'no history'}`);
    }
    return;
  }
  const [kind, word] = args;
  const dryRun = args.includes('--dry-run');
  if (!kind || !word || !isKnowledgeSubject(kind, word)) {
    throw new Error('Usage: npm run kb:promote -- <fabric|fibre|garment> <vocabulary word> [--dry-run]   (or --list)');
  }
  const { data, error } = await db.select('subject_kind, subject, note, sources, model, created_at')
    .eq('subject_kind', kind).eq('subject', word).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`No AI note for ${kind} "${word}" yet (it is written the first time a scan needs it).`);
  const row = data as Row;

  const files = { fabrics: readCsvFile(join(DIR, 'fabrics.csv')), garments: readCsvFile(join(DIR, 'garments.csv')) };
  const r = promoteNote(toNote(row), row.created_at.slice(0, 10), files);
  if (!r.filled.length && !r.created) return console.log(`${r.file} ${r.id}: nothing to add (every field is already filled).`);

  console.log(`${r.file} ${r.id}: ${r.created ? 'new row' : 'existing row'}; filled ${r.filled.join(', ')}.`);
  if (row.note.history && row.sources.length) {
    console.log('Sources to open and check before reviewing:');
    for (const s of row.sources) console.log(`  - ${s.citation}: ${s.url}`);
  }
  if (dryRun) return console.log('Dry run: nothing written.');
  writeCsvFile(join(DIR, r.file), r.file === 'fabrics.csv' ? files.fabrics : files.garments);
  console.log(`Written. Check the text, then: npm run kb:import && npm run kb:review -- ${r.id} "<your name>"`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
