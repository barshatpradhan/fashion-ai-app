/**
 * The shipped knowledge base read straight from content/kb/*.csv (no database), for tests and scripts.
 * Rows come back in file order, table by table, as the import stores them (kb_items.position).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TABLES, parseCsv, toPayloads, type FileRows } from '@/lib/kb/tables';
import { payloadToEntry } from '@/lib/kb/entries';
import type { KbEntry } from '@/lib/domain/types';

export function readKbFiles(dir: string): FileRows[] {
  return TABLES.map((table) => ({ table, rows: parseCsv(readFileSync(join(dir, table.file), 'utf8'), table.columns) }));
}

/** Every row as a KbEntry with the given status (e.g. 'reviewed' to exercise matching on all content). */
export function loadKbFromCsv(dir: string, status: KbEntry['status']): KbEntry[] {
  return toPayloads(readKbFiles(dir)).map((p) => payloadToEntry(p, status));
}
