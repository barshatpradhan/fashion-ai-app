/**
 * Turns a checked AI note (kb_ai_notes, lib/ai/knowledge.ts) into a content/kb CSV row (owner, 2026-12-01). The row is
 * then imported and published like any other: npm run kb:import, then npm run kb:review after opening every source.
 * Only empty fields are filled, so nothing a person wrote is ever overwritten; history goes in only with its sources.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import { tableFor, type CsvRow } from '@/lib/kb/tables';
import { FIBRES } from '@/lib/domain/vocabulary';
import type { KnowledgeNote } from '@/lib/ai/knowledge';

export type CsvFile = { columns: string[]; rows: CsvRow[]; eol: string; trailingEol: boolean };

const quote = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The file's text, in the same layout content/kb uses (checked byte for byte against every file in tests). */
export function csvText(f: CsvFile): string {
  const lines = [f.columns.join(','), ...f.rows.map((r) => f.columns.map((c) => quote(r[c] ?? '')).join(','))];
  return lines.join(f.eol) + (f.trailingEol ? f.eol : '');
}

export function readCsvFile(path: string): CsvFile {
  const raw = readFileSync(path, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const columns = raw.slice(0, raw.indexOf(eol)).split(',');
  const rows = (parse(raw, { columns: true, skip_empty_lines: true, bom: true }) as CsvRow[])
    .map((r) => Object.fromEntries(columns.map((c) => [c, (r[c] ?? '').toString()])));
  return { columns, rows, eol, trailingEol: raw.endsWith(eol) };
}

export const writeCsvFile = (path: string, f: CsvFile) => writeFileSync(path, csvText(f));

export type Promotion = { file: 'fabrics.csv' | 'garments.csv'; id: string; created: boolean; filled: string[] };

const titleOf = (word: string) => word.replace(/(^|[\s-])(\w)/g, (_, sep: string, c: string) => sep + c.toUpperCase());
const slug = (word: string) => word.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-');

/** Adds the note to `files` in place (validated with the importer's own rules) and says what changed. */
export function promoteNote(
  note: KnowledgeNote, accessed: string, files: { fabrics: CsvFile; garments: CsvFile },
): Promotion {
  const isGarment = note.kind === 'garment';
  const file = isGarment ? files.garments : files.fabrics;
  const key = isGarment ? 'garment_type' : 'fabric';
  let row = file.rows.find((r) => r[key] === note.word);
  let created = false;
  if (!row) {
    if (isGarment) throw new Error(`garments.csv has no row for "${note.word}"; add one (parts and construction) first`);
    row = Object.fromEntries(file.columns.map((c) => [c, ''])) as CsvRow;
    Object.assign(row, {
      id: `fabric-${slug(note.word)}`, title: titleOf(note.word), fabric: note.word,
      material_kind: (FIBRES as readonly string[]).includes(note.word) ? 'fibre' : 'fabric', tags: note.word,
    });
    file.rows.push(row);
    created = true;
  }

  const filled: string[] = [];
  const fill = (column: string, value: string) => {
    if (value && !row![column]?.trim() && file.columns.includes(column)) {
      row![column] = value;
      filled.push(column);
    }
  };
  fill('body', note.summary);
  fill(isGarment ? 'construction' : 'made', note.made);
  fill('recognise', note.recognise);
  if (!isGarment) fill('care', note.care);
  if (note.history && note.sources.length && !row.history?.trim() && !row.history_sources?.trim()) {
    row.history = note.history;
    row.history_sources = JSON.stringify(note.sources.map((s) => ({ citation: s.citation, url: s.url, accessed })));
    filled.push('history');
  }

  const errors = tableFor(isGarment ? 'garment' : 'fabric').validate(row);
  if (errors.length) throw new Error(`${row.id}: ${errors.join('; ')}`);
  return { file: isGarment ? 'garments.csv' : 'fabrics.csv', id: row.id, created, filled };
}
