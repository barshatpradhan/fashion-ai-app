import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { promoteNote, csvText, readCsvFile } from '@/lib/kb/promote';
import type { KnowledgeNote } from '@/lib/ai/knowledge';

// Owner, 2026-12-01: a script turns a checked AI note (kb_ai_notes) into a content/kb CSV row, published with kb:review.

const TWO = [
  { citation: 'CAMEO', url: 'https://cameo.mfa.org/wiki/Crepe' },
  { citation: 'FIT', url: 'https://exhibitions.fitnyc.edu/fabric-in-fashion/' },
];
const note = (o: Partial<KnowledgeNote> = {}): KnowledgeNote => ({
  kind: 'fabric', word: 'crepe', summary: 'A crinkled fabric.', made: 'Twisted yarns.', recognise: 'Pebbly surface.', care: 'Wash gently.',
  history: 'Known since the 18th century.', sources: TWO, model: 'gpt-test', ...o,
});
const fabrics = () => readCsvFile('content/kb/fabrics.csv');
const garments = () => readCsvFile('content/kb/garments.csv');

describe('csv round trip', () => {
  it('reproduces every content/kb file byte for byte', () => {
    for (const f of ['recipes', 'history', 'fabrics', 'garments']) {
      const path = `content/kb/${f}.csv`;
      expect(csvText(readCsvFile(path)), f).toBe(readFileSync(path, 'utf8'));
    }
  });
});

describe('promoteNote', () => {
  it('fills only the empty fields of an existing fabric row, and adds the dated history sources', () => {
    const file = fabrics();
    const before = { ...file.rows.find((r) => r.fabric === 'crepe')! };
    const r = promoteNote(note(), '2026-12-01', { fabrics: file, garments: garments() });
    const after = file.rows.find((x) => x.fabric === 'crepe')!;
    expect(r).toMatchObject({ file: 'fabrics.csv', id: before.id, created: false });
    for (const k of ['body', 'made', 'recognise', 'care'] as const) {
      expect(after[k], k).toBe(before[k] || { body: 'A crinkled fabric.', made: 'Twisted yarns.', recognise: 'Pebbly surface.', care: 'Wash gently.' }[k]);
    }
    expect(after.history).toBe('Known since the 18th century.');
    expect(JSON.parse(after.history_sources)).toEqual(TWO.map((s) => ({ ...s, accessed: '2026-12-01' })));
    expect(r.filled).toContain('history');
  });

  it('never overwrites a history a person wrote', () => {
    const file = fabrics();
    const cotton = file.rows.find((r) => r.fabric === 'cotton')!;
    const was = cotton.history;
    const r = promoteNote(note({ kind: 'fibre', word: 'cotton' }), '2026-12-01', { fabrics: file, garments: garments() });
    expect(cotton.history).toBe(was);
    expect(r.filled).not.toContain('history');
  });

  it('creates a fabric row when there is none', () => {
    const file = fabrics();
    file.rows = file.rows.filter((r) => r.fabric !== 'crepe');
    const r = promoteNote(note(), '2026-12-01', { fabrics: file, garments: garments() });
    expect(r).toMatchObject({ file: 'fabrics.csv', id: 'fabric-crepe', created: true });
    expect(file.rows.at(-1)).toMatchObject({ id: 'fabric-crepe', title: 'Crepe', fabric: 'crepe', material_kind: 'fabric', tags: 'crepe', body: 'A crinkled fabric.' });
  });

  it('a garment note fills the garment type row (its history and anything empty)', () => {
    const file = garments();
    const vest = file.rows.find((r) => r.garment_type === 'vest')!;
    expect(vest.history).toBe('');
    const r = promoteNote(note({ kind: 'garment', word: 'vest', care: '' }), '2026-12-01', { fabrics: fabrics(), garments: file });
    expect(r).toMatchObject({ file: 'garments.csv', id: vest.id, created: false });
    expect(vest.history).toBe('Known since the 18th century.');
  });

  it('a note without history adds no sources', () => {
    const file = garments();
    const r = promoteNote(note({ kind: 'garment', word: 'vest', history: '', sources: [] }), '2026-12-01', { fabrics: fabrics(), garments: file });
    expect(file.rows.find((x) => x.garment_type === 'vest')!.history_sources).toBe('');
    expect(r.filled).not.toContain('history');
  });

  it('refuses a result the importer would reject', () => {
    expect(() => promoteNote(note({ kind: 'fabric', word: 'unobtainium' }), '2026-12-01', { fabrics: fabrics(), garments: garments() }))
      .toThrow(/not one of FABRICS/);
  });
});
