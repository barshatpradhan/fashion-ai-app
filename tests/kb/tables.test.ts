import { describe, it, expect, vi } from 'vitest';
import { TABLES, tableFor, parseCsv, validateAll, toPayloads, type CsvRow, type FileRows } from '@/lib/kb/tables';
import { runKbImport, KbImportRefused, describeCounts, type ImportCounts } from '@/lib/kb/importKb';
import { reviewBlocker } from '@/lib/kb/review';
import { payloadToEntry } from '@/lib/kb/entries';
import type { KbEntry } from '@/lib/domain/types';

const SRC2 = JSON.stringify([
  { citation: 'Museum A', url: 'https://museum.example/a', accessed: '2026-11-30' },
  { citation: 'Encyclopedia B', url: 'https://encyclopedia.example/b', accessed: '2026-11-30' },
]);
const blank = (kind: KbEntry['kind']) => Object.fromEntries(tableFor(kind).columns.map((c) => [c, ''])) as CsvRow;
const recipe = (o: Partial<CsvRow> = {}): CsvRow => ({ ...blank('redesign'), id: 'r-1', title: 'Crop it', body: 'B', tags: 'shirt|cotton', difficulty: 'beginner', steps: 'Cut|Hem', result: 'A cropped shirt.', garment_types: 'shirt', ...o });
const hist = (o: Partial<CsvRow> = {}): CsvRow => ({ ...blank('history'), id: 'h-1', title: 'Seersucker', named_style: 'seersucker', body: 'H', sources: SRC2, ...o });
const fab = (o: Partial<CsvRow> = {}): CsvRow => ({ ...blank('fabric'), id: 'f-1', title: 'Linen', fabric: 'linen', tags: 'linen|shirt', body: 'F', ...o });
const gar = (o: Partial<CsvRow> = {}): CsvRow => ({ ...blank('garment'), id: 'g-1', title: 'Shirt', garment_type: 'shirt', tags: 'shirt', parts: 'collar|cuffs', construction: 'C', ...o });
const v = (kind: KbEntry['kind'], row: CsvRow) => tableFor(kind).validate(row).join('; ');
const files = (o: Partial<Record<KbEntry['kind'], CsvRow[]>>): FileRows[] => TABLES.map((table) => ({ table, rows: o[table.kind] ?? [] }));

describe('recipes.csv', () => {
  it('accepts a valid row', () => expect(v('redesign', recipe())).toBe(''));
  it('needs id, title, difficulty and steps', () => {
    expect(v('redesign', recipe({ id: '' }))).toMatch(/id/);
    expect(v('redesign', recipe({ title: ' ' }))).toMatch(/title/);
    expect(v('redesign', recipe({ difficulty: 'expert' }))).toMatch(/difficulty/);
    expect(v('redesign', recipe({ steps: '' }))).toMatch(/steps/);
  });
  it('takes vocabulary tags and garment types only', () => {
    expect(v('redesign', recipe({ tags: 'shirt|sparkly' }))).toMatch(/sparkly/);
    expect(v('redesign', recipe({ tags: 'Shirt' }))).toMatch(/lowercase/);
    expect(v('redesign', recipe({ garment_types: 'shirt|kaftan' }))).toMatch(/kaftan/);
  });
  it('limits the result line', () => expect(v('redesign', recipe({ result: 'x'.repeat(401) }))).toMatch(/400/));
  // A recipe with no garment types was offered for any garment sharing a tag (a T-shirt tote for a jumpsuit).
  it('needs the garment types it can be made from', () => {
    expect(v('redesign', recipe({ garment_types: '' }))).toMatch(/garment_types/);
  });
});

describe('history.csv', () => {
  it('accepts a valid row', () => expect(v('history', hist())).toBe(''));
  it('needs a Named Style (not a generic tag) and sources', () => {
    expect(v('history', hist({ named_style: '' }))).toMatch(/named_style/);
    expect(v('history', hist({ named_style: 'cotton' }))).toMatch(/Named Style/);
    expect(v('history', hist({ sources: '' }))).toMatch(/sources/);
    expect(v('history', hist({ sources: '[]' }))).toMatch(/sources/);
  });
  it('checks every source: citation, accessed date, http(s) url', () => {
    expect(v('history', hist({ sources: 'not json' }))).toMatch(/JSON/);
    expect(v('history', hist({ sources: JSON.stringify([{ citation: 'x', url: 'ftp://a', accessed: 'd' }]) }))).toMatch(/http/);
    expect(v('history', hist({ sources: JSON.stringify([{ citation: 'x', url: 'https://a.b' }]) }))).toMatch(/accessed/);
  });
  it('is tagged with exactly its Named Style', () => {
    expect(toPayloads(files({ history: [hist()] }))[0].tags).toEqual(['seersucker']);
  });
});

describe('fabrics.csv and garments.csv', () => {
  it('fabric must be one of FABRICS and its first tag', () => {
    expect(v('fabric', fab())).toBe('');
    expect(v('fabric', fab({ fabric: 'unobtainium', tags: 'cotton' }))).toMatch(/FABRICS/);
    expect(v('fabric', fab({ tags: 'shirt|linen' }))).toMatch(/first tag/);
  });
  it('garment type must be a vocabulary type with parts and construction notes', () => {
    expect(v('garment', gar())).toBe('');
    expect(v('garment', gar({ garment_type: 'kaftan', tags: 'shirt' }))).toMatch(/garment_type/);
    expect(v('garment', gar({ parts: '' }))).toMatch(/parts/);
    expect(v('garment', gar({ construction: '' }))).toMatch(/construction/);
    expect(v('garment', gar({ common_fabrics: 'cotton|unobtainium' }))).toMatch(/unobtainium/);
  });
});

describe('rules across rows', () => {
  it('one history row per Named Style; one row per fabric and garment type', () => {
    expect(validateAll(files({ history: [hist(), hist({ id: 'h-2' })] })).join()).toMatch(/named_style "seersucker" already has a row/);
    expect(validateAll(files({ fabric: [fab(), fab({ id: 'f-2' })] })).join()).toMatch(/fabric "linen" already/);
    expect(validateAll(files({ garment: [gar(), gar({ id: 'g-2' })] })).join()).toMatch(/garment_type "shirt" already/);
  });
  it('ids are unique across all files (they share kb_items.slug)', () => {
    expect(validateAll(files({ redesign: [recipe({ id: 'same' })], fabric: [fab({ id: 'same' })] })).join()).toMatch(/also used in recipes.csv/);
  });
});

describe('payloads', () => {
  it('detail has exactly the detail table\'s columns (what 0013 kb_import writes)', () => {
    const cols: Record<string, string[]> = {
      redesign: ['body', 'difficulty', 'time_estimate', 'tools', 'steps', 'result', 'garment_types', 'skills', 'edit_area'],
      history: ['named_style', 'body', 'era', 'sources'],
      fabric: ['fabric', 'material_kind', 'body', 'made', 'recognise', 'care', 'sewing_tips', 'cutting_tips', 'history', 'history_sources'],
      garment: ['garment_type', 'body', 'parts', 'construction', 'recognise', 'remakes_well', 'common_fabrics', 'history', 'history_sources'],
    };
    for (const p of toPayloads(files({ redesign: [recipe()], history: [hist()], fabric: [fab()], garment: [gar()] }))) {
      expect(Object.keys(p.detail).sort(), p.kind).toEqual([...cols[p.kind]].sort());
    }
  });
  it('position is the row\'s order in its file', () => {
    expect(toPayloads(files({ redesign: [recipe(), recipe({ id: 'r-2' })] })).map((p) => p.position)).toEqual([0, 1]);
  });
  it('parses quoted fields, commas and pipes', () => {
    const rows = parseCsv('id,title,body,tags,difficulty,time_estimate,tools,steps,result,garment_types,skills\nr-1,"A, B",body,shirt|cotton,beginner,,"needle, thread",one|two,,,\n', tableFor('redesign').columns);
    expect(rows[0].title).toBe('A, B');
    expect(toPayloads(files({ redesign: rows }))[0].detail.steps).toEqual(['one', 'two']);
  });
});

describe('kb:import', () => {
  const counts = (): ImportCounts => {
    const z = { inserted: 0, updated: 0, unchanged: 0, resultOnly: 0 };
    return { redesign: { ...z }, history: { ...z }, fabric: { ...z }, garment: { ...z } };
  };
  it('writes nothing when any row in any file is invalid', async () => {
    const importRows = vi.fn(async () => counts());
    await expect(runKbImport(files({ redesign: [recipe()], history: [hist({ sources: '' })] }), { importRows })).rejects.toBeInstanceOf(KbImportRefused);
    expect(importRows).not.toHaveBeenCalled();
  });
  it('sends every row of every file in one call', async () => {
    const importRows = vi.fn(async () => counts());
    await runKbImport(files({ redesign: [recipe()], history: [hist()], fabric: [fab()], garment: [gar()] }), { importRows });
    expect(importRows).toHaveBeenCalledTimes(1);
    const sent = (importRows.mock.calls as unknown as { kind: string }[][][])[0][0];
    expect(sent.map((p) => p.kind)).toEqual(['redesign', 'history', 'fabric', 'garment']);
  });
  it('reports inserted / updated / unchanged per table', () => {
    const c = counts();
    c.redesign.inserted = 40;
    expect(describeCounts(c)[0]).toBe('kb_recipes: 40 inserted, 0 updated (reset to draft), 0 unchanged, 0 result lines updated (review kept)');
    expect(describeCounts(c)).toHaveLength(4);
  });
});

describe('kb:review', () => {
  const entry = (kind: KbEntry['kind'], row: CsvRow) => payloadToEntry(toPayloads(files({ [kind]: [row] }))[0], 'draft');
  it('lets complete rows of every kind through', () => {
    expect(reviewBlocker(entry('redesign', recipe()))).toBeNull();
    expect(reviewBlocker(entry('history', hist()))).toBeNull();
    expect(reviewBlocker(entry('fabric', fab()))).toBeNull();
    expect(reviewBlocker(entry('garment', gar()))).toBeNull();
  });
  it('refuses history with fewer than two independent sources (the import accepts it as a draft)', () => {
    const one = JSON.stringify([{ citation: 'Wiki', url: 'https://en.wikipedia.org/wiki/X', accessed: '2026-11-30' }]);
    expect(v('history', hist({ sources: one }))).toBe('');
    expect(reviewBlocker(entry('history', hist({ sources: one })))).toMatch(/two independent sources/);
    const sameSite = JSON.stringify([
      { citation: 'A', url: 'https://en.wikipedia.org/wiki/X', accessed: 'd' }, { citation: 'B', url: 'https://www.en.wikipedia.org/wiki/Y', accessed: 'd' },
    ]);
    expect(reviewBlocker(entry('history', hist({ sources: sameSite })))).toMatch(/two different sites/);
  });
  it('refuses a recipe without steps or difficulty, and an unknown slug', () => {
    expect(reviewBlocker({ ...entry('redesign', recipe()), steps: [] })).toMatch(/steps/);
    expect(reviewBlocker({ ...entry('redesign', recipe()), difficulty: undefined })).toMatch(/difficulty/);
    expect(reviewBlocker(null)).toBe('unknown slug');
  });
});

describe('fabric and fibre profiles', () => {
  const ONE = JSON.stringify([{ citation: 'Wiki', url: 'https://en.wikipedia.org/wiki/Denim', accessed: '2026-11-30' }]);
  const denim = (o: Partial<CsvRow> = {}) => fab({ id: 'f-denim', title: 'Denim', fabric: 'denim', tags: 'denim|jeans', material_kind: 'fabric',
    made: 'A twill.', recognise: 'Diagonal ribs.', ...o });

  it('a fibre profile and a fabric profile validate', () => {
    expect(v('fabric', fab({ material_kind: 'fibre' }))).toBe('');
    expect(v('fabric', denim())).toBe('');
  });
  it('material_kind must match the list the word is in', () => {
    expect(v('fabric', fab({ material_kind: 'fabric' }))).toMatch(/linen.*FABRICS/);
    expect(v('fabric', denim({ material_kind: 'fibre' }))).toMatch(/denim.*FIBRES/);
    expect(v('fabric', denim({ material_kind: 'yarn' }))).toMatch(/material_kind/);
  });
  it('a blank material_kind is taken from the list the word is in (old rows stay valid)', () => {
    const [linen, d] = toPayloads(files({ fabric: [fab(), denim({ material_kind: '' })] }));
    expect(linen.detail.material_kind).toBe('fibre');
    expect(d.detail.material_kind).toBe('fabric');
  });
  it('every new column is always sent, null when empty (kb_import compares whole rows)', () => {
    const [p] = toPayloads(files({ fabric: [fab()] }));
    expect(p.detail).toMatchObject({ made: null, recognise: null, history: null, history_sources: null });
  });
  it('history needs sources to import; sources without history are refused', () => {
    expect(v('fabric', denim({ history: 'Woven in Nîmes.' }))).toMatch(/history_sources/);
    expect(v('fabric', denim({ history_sources: ONE }))).toMatch(/history/);
    expect(v('fabric', denim({ history: 'H', history_sources: 'nope' }))).toMatch(/JSON/);
  });
  it('history with one source imports as a draft but kb:review refuses it; two sites publish', () => {
    const row = denim({ history: 'H', history_sources: ONE });
    expect(v('fabric', row)).toBe('');
    const entry = (r: CsvRow) => payloadToEntry(toPayloads(files({ fabric: [r] }))[0], 'draft');
    expect(reviewBlocker(entry(row))).toMatch(/two independent sources/);
    expect(reviewBlocker(entry(denim({ history: 'H', history_sources: SRC2 })))).toBeNull();
    expect(reviewBlocker(entry(denim()))).toBeNull();
  });
  it('the stored entry carries the profile', () => {
    const e = payloadToEntry(toPayloads(files({ fabric: [denim({ history: 'H', history_sources: SRC2 })] }))[0], 'reviewed');
    expect(e).toMatchObject({ fabric: 'denim', materialKind: 'fabric', made: 'A twill.', recognise: 'Diagonal ribs.', history: 'H' });
    expect(e.historySources).toHaveLength(2);
  });
});

// Owner's guide (2026-12-01): a plain jersey jumpsuit showed "No verified history". Garment types now carry an
// optional sourced history, held to the same rule as fabric profiles.
describe('garment history', () => {
  const ONE = JSON.stringify([{ citation: 'Wiki', url: 'https://en.wikipedia.org/wiki/Jumpsuit', accessed: '2026-12-01' }]);
  const entry = (row: CsvRow) => payloadToEntry(toPayloads(files({ garment: [row] }))[0], 'draft');

  it('history is optional; when given it needs sources, and sources need history', () => {
    expect(v('garment', gar({ history: 'H', history_sources: SRC2 }))).toBe('');
    expect(v('garment', gar({ history: 'H' }))).toMatch(/history needs history_sources/);
    expect(v('garment', gar({ history_sources: SRC2 }))).toMatch(/without history/);
  });

  it('is carried to the entry, and always sent (null when blank) so an unchanged row keeps its review', () => {
    expect(entry(gar({ history: 'H', history_sources: SRC2 }))).toMatchObject({ history: 'H', historySources: JSON.parse(SRC2) });
    const blank = toPayloads(files({ garment: [gar()] }))[0].detail;
    expect(blank).toHaveProperty('history', null);
    expect(blank).toHaveProperty('history_sources', null);
  });

  it('publishing needs two independent sites', () => {
    expect(reviewBlocker(entry(gar({ history: 'H', history_sources: SRC2 })))).toBeNull();
    expect(reviewBlocker(entry(gar({ history: 'H', history_sources: ONE })))).toMatch(/two independent sources/);
  });
});

describe('history.csv: pattern rows', () => {
  it('named_style may be one of the history patterns (polka-dot, floral, animal-print), not any generic tag', () => {
    expect(v('history', hist({ named_style: 'polka-dot' }))).toBe('');
    expect(v('history', hist({ named_style: 'floral' }))).toBe('');
    expect(v('history', hist({ named_style: 'solid' }))).toMatch(/Named Style/);
  });
  it('a pattern row can be published with two sources', () => {
    const e = payloadToEntry(toPayloads(files({ history: [hist({ named_style: 'animal-print' })] }))[0], 'draft');
    expect(reviewBlocker(e)).toBeNull();
  });
});

// Owner, 2026-12-01: masked Concept editing. A recipe names the part it changes (edit_area), so only that part of the
// garment is redrawn and the rest stays the original photo.
describe('recipes.csv: edit_area', () => {
  it('is optional, and when given is one of the known areas', () => {
    expect(v('redesign', recipe({ edit_area: 'sleeves' }))).toBe('');
    expect(v('redesign', recipe({ edit_area: '' }))).toBe('');
    expect(v('redesign', recipe({ edit_area: 'armpits' }))).toMatch(/edit_area/);
  });
  it('is carried to the entry, and always sent (null when blank)', () => {
    const p = toPayloads(files({ redesign: [recipe({ edit_area: 'hem' })] }))[0];
    expect(payloadToEntry(p, 'draft').editArea).toBe('hem');
    expect(toPayloads(files({ redesign: [recipe()] }))[0].detail).toHaveProperty('edit_area', null);
  });
});
