import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { matchEntries } from '@/lib/domain/matching';
import { loadKbFromCsv } from '@/lib/kb/csvEntries';
import { SCENARIOS, ORIGINAL_SLUGS } from '../fixtures/kb/scenarios';

// Recorded from the single-table KB (entries.csv) before the split. The same 33 rows, now read from the
// per-table CSVs, must give exactly the same matches: same history, same recipes in the same order, same
// fabric notes, same free recipe, same style questions.
const before = JSON.parse(readFileSync(path.resolve(__dirname, '../fixtures/kb/matching-before.json'), 'utf8')) as Record<string, unknown>;
const original = new Set(ORIGINAL_SLUGS);
const entries = loadKbFromCsv(path.resolve(__dirname, '../../content/kb'), 'reviewed').filter((e) => original.has(e.id));

describe('matching after the KB split (existing rows only)', () => {
  it('still has all 33 original rows', () => {
    expect(entries.map((e) => e.id).sort()).toEqual([...ORIGINAL_SLUGS].sort());
  });

  it.each(SCENARIOS.map((s) => [s.name, s] as const))('%s: same result as before the split', (_name, s) => {
    const m = matchEntries(s.v, s.c, entries);
    expect({
      history: m.history.map((e) => e.id), recipes: m.recipes.map((e) => e.id), fabricNotes: m.fabricNotes.map((e) => e.id),
      freeRecipeId: m.freeRecipeId, styleQuestions: m.styleQuestions,
    }).toEqual(before[s.name]);
  });
});
