/**
 * Imports content/kb/{recipes,history,fabrics,garments}.csv into the split KB tables (0013_kb_split.sql).
 *   npm run kb:import                       validate everything, then write (drafts only)
 *   npm run kb:import -- --out <file.json>  validate and write the payload to a file instead (no database);
 *                                           used to prove an import inside a rolled-back transaction
 *   npm run kb:import -- --dir <folder>     read the CSVs from another folder
 */
import { writeFileSync } from 'node:fs';
import { adminClient } from '@/lib/db/admin';
import { readKbFiles } from '@/lib/kb/csvEntries';
import { runKbImport, describeCounts, type ImportCounts } from '@/lib/kb/importKb';
import { toPayloads } from '@/lib/kb/tables';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const dir = arg('dir') ?? 'content/kb';
  const files = readKbFiles(dir);
  const out = arg('out');
  const counts = await runKbImport(files, {
    importRows: async (payload) => {
      if (out) {
        writeFileSync(out, JSON.stringify(payload));
        const zero = () => ({ inserted: 0, updated: 0, unchanged: 0, resultOnly: 0 });
        const c: ImportCounts = { redesign: zero(), history: zero(), fabric: zero(), garment: zero() };
        for (const p of payload) c[p.kind].inserted++;
        return c;
      }
      const { data, error } = await adminClient().rpc('kb_import', { p_rows: payload });
      if (error) throw new Error(error.message);
      return data as ImportCounts;
    },
  });
  if (out) {
    console.log(`Valid. Wrote ${toPayloads(files).length} rows to ${out} (no database write). Rows per table:`);
    for (const f of files) console.log(`  ${f.table.table}: ${f.rows.length}`);
    return;
  }
  for (const line of describeCounts(counts)) console.log(line);
  console.log('New and changed rows are drafts: nothing shows in the app until it is reviewed (npm run kb:review).');
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
