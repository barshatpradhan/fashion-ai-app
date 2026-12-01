import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { matchEntries } from '@/lib/domain/matching';
import { loadKbFromCsv } from '@/lib/kb/csvEntries';
import { SCENARIOS, ORIGINAL_SLUGS } from '../fixtures/kb/scenarios';

// Recorded from the single-table KB (entries.csv) before the split. The same 33 rows, now read from the
// per-table CSVs, must give exactly the same matches: same history, same recipes in the same order, same
// fabric notes, same free recipe, same style questions.
// Recipes re-recorded on 2026-12-01, on purpose: a recipe must now fit the garment (its garment types and the
// fabric it is written for; owner's guide). History, fabric notes and style questions are unchanged.
// Re-recorded again on 2026-12-01: small redesigns of the same garment come first, and a recipe whose result line
// describes another garment (sashiko on a denim jacket) is not offered for jeans (owner: "do some little redesigns").
const before = JSON.parse(readFileSync(path.resolve(__dirname, '../fixtures/kb/matching-before.json'), 'utf8')) as Record<string, unknown>;
/**
 * Rows dropped since the split, on purpose. history-houndstooth: no second independent source could be
 * verified (2026-11-30), so the houndstooth blazer no longer shows history. Everything else must match.
 */
const DROPPED = new Set(['history-houndstooth']);
const original = new Set(ORIGINAL_SLUGS.filter((s) => !DROPPED.has(s)));
const entries = loadKbFromCsv(path.resolve(__dirname, '../../content/kb'), 'reviewed').filter((e) => original.has(e.id));

const withoutDropped = (expected: unknown) => {
  const e = expected as { history: string[] };
  return { ...e, history: e.history.filter((id) => !DROPPED.has(id)) };
};

describe('matching after the KB split (existing rows only)', () => {
  it('still has all the original rows except those dropped on purpose', () => {
    expect(entries.map((e) => e.id).sort()).toEqual([...original].sort());
  });

  it.each(SCENARIOS.map((s) => [s.name, s] as const))('%s: same result as before the split', (_name, s) => {
    const m = matchEntries(s.v, s.c, entries);
    expect({
      history: m.history.map((e) => e.id), recipes: m.recipes.map((e) => e.id), fabricNotes: m.fabricNotes.map((e) => e.id),
      freeRecipeId: m.freeRecipeId, styleQuestions: m.styleQuestions,
    }).toEqual(withoutDropped(before[s.name]));
  });
});
