/**
 * `npm run kb:import`: every file is validated first and nothing is written if any row is invalid. The
 * write itself is one database call (public.kb_import), so it is all or nothing as well. Per table:
 * new rows are inserted as drafts, changed rows reset to draft, a changed recipe `result` alone keeps the
 * review, unchanged rows are left alone.
 */
import { validateAll, toPayloads, type FileRows, type ItemPayload } from '@/lib/kb/tables';
import type { KbKind } from '@/lib/domain/types';

export type TableCounts = { inserted: number; updated: number; unchanged: number; resultOnly: number };
export type ImportCounts = Record<KbKind, TableCounts>;
export type KbImportIo = { importRows(payload: ItemPayload[]): Promise<ImportCounts> };

export class KbImportRefused extends Error {
  constructor(public problems: string[]) {
    super(`KB import refused (nothing was written):\n${problems.join('\n')}`);
    this.name = 'KbImportRefused';
  }
}

/** Validates, then writes. Throws KbImportRefused (before any write) when a row is invalid. */
export async function runKbImport(files: FileRows[], io: KbImportIo): Promise<ImportCounts> {
  const problems = validateAll(files);
  if (problems.length) throw new KbImportRefused(problems);
  return io.importRows(toPayloads(files));
}

const NAMES: Record<KbKind, string> = { redesign: 'kb_recipes', history: 'kb_history', fabric: 'kb_fabrics', garment: 'kb_garments' };

/** One line per table, e.g. "kb_recipes: 40 inserted, 0 updated (reset to draft), 20 unchanged". */
export function describeCounts(c: ImportCounts): string[] {
  return (Object.keys(NAMES) as KbKind[]).map((k) => {
    const t = c[k];
    const result = k === 'redesign' ? `, ${t.resultOnly} result lines updated (review kept)` : '';
    return `${NAMES[k]}: ${t.inserted} inserted, ${t.updated} updated (reset to draft), ${t.unchanged} unchanged${result}`;
  });
}
