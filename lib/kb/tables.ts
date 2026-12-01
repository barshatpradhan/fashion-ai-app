/**
 * The knowledge base's four tables, as CSV files in content/kb/ and as database rows (0013_kb_split.sql).
 * One definition per table: its file, its columns, how a row is checked, and how it becomes an import
 * payload ({slug, kind, title, tags, position, detail}). `detail` has exactly the detail table's columns.
 *
 * Lists in CSV cells are `|`-separated. Every row is imported as a draft; only `kb:review` publishes it.
 */
import { parse } from 'csv-parse/sync';
import { NAMED_STYLES, GENERIC_TAGS, MATERIALS, GARMENT_TYPES, FIBRES, FABRICS, HISTORY_SUBJECTS, EDIT_AREAS } from '@/lib/domain/vocabulary';
import type { KbKind } from '@/lib/domain/types';

export const RESULT_MAX = 400;
export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'] as const;

/** A history row belongs to a Named Style or a history pattern (polka-dot, floral, animal-print). */
const named = new Set<string>(HISTORY_SUBJECTS);
const vocab = new Set<string>([...NAMED_STYLES, ...GENERIC_TAGS]);
const fabrics = new Set<string>(MATERIALS);
const fibreSet = new Set<string>(FIBRES);
const fabricSet = new Set<string>(FABRICS);
export const MATERIAL_KINDS = ['fabric', 'fibre'] as const;
const garmentTypes = new Set<string>(GARMENT_TYPES);

export type CsvRow = Record<string, string>;
export type Source = { citation: string; url: string; accessed: string };
export type ItemPayload = {
  slug: string; kind: KbKind; title: string; tags: string[]; position: number; detail: Record<string, unknown>;
};

export type TableDef = {
  kind: KbKind;
  /** Database detail table. */
  table: 'kb_recipes' | 'kb_history' | 'kb_fabrics' | 'kb_garments';
  file: string;
  columns: readonly string[];
  validate(row: CsvRow): string[];
  toPayload(row: CsvRow, position: number): ItemPayload;
  /** The column that must be unique across the file (one history row per Named Style, ...), if any. */
  uniqueBy?: string;
};

// ------------------------------------------------------------------ shared helpers
export function splitList(s: string | undefined): string[] {
  return (s ?? '').split('|').map((x) => x.trim()).filter(Boolean);
}
const text = (s: string | undefined) => (s ?? '').trim() || null;
/** Body is stored as written (not trimmed), as before the split, so existing rows compare unchanged. */
const bodyOf = (s: string | undefined) => s || null;

export function parseCsv(content: string, columns: readonly string[]): CsvRow[] {
  const records = parse(content, { columns: true, skip_empty_lines: true, trim: false, bom: true }) as Record<string, string>[];
  return records.map((r) => Object.fromEntries(columns.map((c) => [c, (r[c] ?? '').toString()])));
}

/** Tag rules shared by import and review. */
export function tagErrors(kind: KbKind, tags: string[]): string[] {
  const errors: string[] = [];
  for (const t of tags) {
    if (t !== t.toLowerCase()) errors.push(`tag "${t}" must be lowercase`);
    else if (!vocab.has(t)) errors.push(`tag "${t}" is not in the vocabulary`);
    else if (kind === 'history' && !named.has(t)) errors.push(`history tag "${t}" must be a Named Style`);
  }
  return errors;
}

/** Shape check for a parsed sources value. Null when fine. */
export function sourcesShapeError(v: unknown): string | null {
  if (!Array.isArray(v)) return 'sources must be a JSON array';
  for (const [i, s] of v.entries()) {
    const o = s as Partial<Source> | null;
    if (!o || typeof o.citation !== 'string' || !o.citation.trim()) return `sources[${i}] needs a citation`;
    if (typeof o.accessed !== 'string' || !o.accessed.trim()) return `sources[${i}] needs an accessed date`;
    if (typeof o.url !== 'string' || !/^https?:\/\/\S+$/i.test(o.url)) return `sources[${i}] needs an http(s) url`;
  }
  return null;
}

function parseSources(raw: string): { sources: Source[] } | { error: string } {
  if (!raw.trim()) return { sources: [] };
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return { error: 'sources is not valid JSON' }; }
  const err = sourcesShapeError(v);
  return err ? { error: err } : { sources: v as Source[] };
}

function common(row: CsvRow, kind: KbKind, tags: string[]): string[] {
  const errors: string[] = [];
  if (!row.id.trim()) errors.push('id is required');
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(row.id.trim())) errors.push('id must be lowercase words joined by hyphens');
  if (!row.title.trim()) errors.push('title is required');
  errors.push(...tagErrors(kind, tags));
  return errors;
}
const notIn = (values: string[], set: Set<string>, what: string) =>
  values.filter((v) => !set.has(v)).map((v) => `${what} "${v}" is not in the vocabulary`);

// ------------------------------------------------------------------ recipes
const recipes: TableDef = {
  kind: 'redesign', table: 'kb_recipes', file: 'recipes.csv',
  columns: ['id', 'title', 'body', 'tags', 'difficulty', 'time_estimate', 'tools', 'steps', 'result', 'garment_types', 'skills', 'edit_area'],
  validate(row) {
    const errors = common(row, 'redesign', splitList(row.tags));
    if (!(DIFFICULTIES as readonly string[]).includes(row.difficulty)) errors.push(`difficulty must be one of ${DIFFICULTIES.join('|')}`);
    if (splitList(row.steps).length === 0) errors.push('steps must not be empty');
    if ((row.result ?? '').trim().length > RESULT_MAX) errors.push(`result must be ${RESULT_MAX} characters or fewer`);
    if (splitList(row.garment_types).length === 0) errors.push('garment_types must list the garments it is made from');
    const area = (row.edit_area ?? '').trim();
    if (area && !(EDIT_AREAS as readonly string[]).includes(area)) errors.push(`edit_area must be one of ${EDIT_AREAS.join('|')}`);
    errors.push(...notIn(splitList(row.garment_types), garmentTypes, 'garment type'));
    return errors;
  },
  toPayload(row, position) {
    return {
      slug: row.id.trim(), kind: 'redesign', title: row.title.trim(), tags: splitList(row.tags), position,
      detail: {
        body: bodyOf(row.body), difficulty: row.difficulty || null, time_estimate: text(row.time_estimate),
        tools: splitList(row.tools), steps: splitList(row.steps), result: text(row.result),
        garment_types: splitList(row.garment_types), skills: splitList(row.skills), edit_area: text(row.edit_area),
      },
    };
  },
};

// ------------------------------------------------------------------ history
const history: TableDef = {
  kind: 'history', table: 'kb_history', file: 'history.csv', uniqueBy: 'named_style',
  columns: ['id', 'title', 'named_style', 'era', 'body', 'sources'],
  validate(row) {
    const style = row.named_style.trim();
    const errors = common(row, 'history', style ? [style] : []);
    if (!style) errors.push('named_style is required');
    const parsed = parseSources(row.sources);
    if ('error' in parsed) errors.push(parsed.error);
    else if (parsed.sources.length === 0) errors.push('history needs sources');
    // Two independent sources are required to PUBLISH (kb:review, sourceSites); a draft may hold fewer.
    return errors;
  },
  toPayload(row, position) {
    const parsed = parseSources(row.sources);
    return {
      // A history row is tagged with exactly its Named Style: that is what matching looks for.
      slug: row.id.trim(), kind: 'history', title: row.title.trim(), tags: [row.named_style.trim()], position,
      detail: {
        named_style: row.named_style.trim(), body: bodyOf(row.body), era: text(row.era),
        sources: 'sources' in parsed ? parsed.sources : [],
      },
    };
  },
};

/** An optional sourced history (fabric and garment profiles): sources need history and history needs sources. */
function profileHistoryErrors(row: CsvRow): string[] {
  const errors: string[] = [];
  const history = (row.history ?? '').trim();
  const rawSources = (row.history_sources ?? '').trim();
  if (rawSources) {
    const parsed = parseSources(rawSources);
    if ('error' in parsed) errors.push(`history_sources: ${parsed.error}`);
    else if (!history) errors.push('history_sources given without history');
  }
  if (history && !rawSources) errors.push('history needs history_sources');
  return errors;
}

/** Always both keys (null when empty): kb_import compares whole rows, so an unchanged reviewed row keeps its review. */
function profileHistoryDetail(row: CsvRow): { history: string | null; history_sources: Source[] | null } {
  const parsed = parseSources(row.history_sources ?? '');
  return { history: text(row.history), history_sources: 'sources' in parsed && parsed.sources.length ? parsed.sources : null };
}

// ------------------------------------------------------------------ fabrics
const fabricsTable: TableDef = {
  kind: 'fabric', table: 'kb_fabrics', file: 'fabrics.csv', uniqueBy: 'fabric',
  // One profile per fabric (FABRICS) or fibre (FIBRES). material_kind may be left blank: it is then taken from
  // the list the word is in. History is optional, but needs sources (two sites to publish: kb:review).
  columns: ['id', 'title', 'fabric', 'material_kind', 'tags', 'body', 'made', 'recognise', 'care', 'sewing_tips', 'cutting_tips',
    'history', 'history_sources'],
  validate(row) {
    const tags = splitList(row.tags);
    const errors = common(row, 'fabric', tags);
    const word = row.fabric.trim();
    const kind = (row.material_kind ?? '').trim();
    if (!fabrics.has(word)) errors.push(`fabric "${row.fabric}" is not one of FABRICS or FIBRES`);
    else if (tags[0] !== word) errors.push('the first tag must be the fabric itself');
    if (kind && !(MATERIAL_KINDS as readonly string[]).includes(kind)) errors.push(`material_kind must be one of ${MATERIAL_KINDS.join('|')}`);
    else if (kind === 'fabric' && fabrics.has(word) && !fabricSet.has(word)) errors.push(`"${word}" is a fibre, not one of FABRICS`);
    else if (kind === 'fibre' && fabrics.has(word) && !fibreSet.has(word)) errors.push(`"${word}" is a fabric, not one of FIBRES`);
    errors.push(...profileHistoryErrors(row));
    return errors;
  },
  toPayload(row, position) {
    const word = row.fabric.trim();
    const kind = (row.material_kind ?? '').trim() || (fibreSet.has(word) ? 'fibre' : 'fabric');
    return {
      slug: row.id.trim(), kind: 'fabric', title: row.title.trim(), tags: splitList(row.tags), position,
      // Every column is always sent (null when empty): kb_import compares whole rows, so an unchanged
      // reviewed row must look identical to keep its review.
      detail: {
        fabric: word, material_kind: kind, body: bodyOf(row.body), made: text(row.made), recognise: text(row.recognise),
        care: text(row.care), sewing_tips: text(row.sewing_tips), cutting_tips: text(row.cutting_tips),
        ...profileHistoryDetail(row),
      },
    };
  },
};

// ------------------------------------------------------------------ garments
const garments: TableDef = {
  kind: 'garment', table: 'kb_garments', file: 'garments.csv', uniqueBy: 'garment_type',
  // History is optional, sourced like a fabric profile's (owner's guide, 2026-12-01; migration 0016).
  columns: ['id', 'title', 'garment_type', 'tags', 'body', 'parts', 'construction', 'recognise', 'remakes_well', 'common_fabrics',
    'history', 'history_sources'],
  validate(row) {
    const tags = splitList(row.tags);
    const errors = common(row, 'garment', tags);
    const type = row.garment_type.trim();
    if (!garmentTypes.has(type)) errors.push(`garment_type "${type}" is not one of the vocabulary's garment types`);
    else if (tags[0] !== type) errors.push('the first tag must be the garment type itself');
    if (splitList(row.parts).length === 0) errors.push('parts must not be empty');
    if (!row.construction.trim()) errors.push('construction is required');
    errors.push(...notIn(splitList(row.common_fabrics), fabrics, 'common fabric'));
    errors.push(...profileHistoryErrors(row));
    return errors;
  },
  toPayload(row, position) {
    return {
      slug: row.id.trim(), kind: 'garment', title: row.title.trim(), tags: splitList(row.tags), position,
      detail: {
        garment_type: row.garment_type.trim(), body: bodyOf(row.body), parts: splitList(row.parts),
        construction: text(row.construction), recognise: text(row.recognise), remakes_well: text(row.remakes_well),
        common_fabrics: splitList(row.common_fabrics), ...profileHistoryDetail(row),
      },
    };
  },
};

export const TABLES: readonly TableDef[] = [recipes, history, fabricsTable, garments];
export const tableFor = (kind: KbKind) => TABLES.find((t) => t.kind === kind)!;

export type FileRows = { table: TableDef; rows: CsvRow[] };

/**
 * Checks every row of every file, plus the rules that span rows: ids unique across all files (they share
 * kb_items.slug) and one row per Named Style / fabric / garment type. Returns problems as "file:id: message".
 */
export function validateAll(files: FileRows[]): string[] {
  const problems: string[] = [];
  const ids = new Map<string, string>();
  for (const { table, rows } of files) {
    const unique = new Map<string, string>();
    for (const row of rows) {
      const at = `${table.file}:${row.id || '(no id)'}`;
      for (const e of table.validate(row)) problems.push(`${at}: ${e}`);
      const id = row.id.trim();
      if (id && ids.has(id)) problems.push(`${at}: id is also used in ${ids.get(id)}`);
      else if (id) ids.set(id, table.file);
      if (table.uniqueBy) {
        const key = (row[table.uniqueBy] ?? '').trim();
        if (key && unique.has(key)) problems.push(`${at}: ${table.uniqueBy} "${key}" already has a row (${unique.get(key)})`);
        else if (key) unique.set(key, id);
      }
    }
  }
  return problems;
}

export { sourceSites } from '@/lib/domain/sources';

export function toPayloads(files: FileRows[]): ItemPayload[] {
  return files.flatMap(({ table, rows }) => rows.map((row, i) => table.toPayload(row, i)));
}
