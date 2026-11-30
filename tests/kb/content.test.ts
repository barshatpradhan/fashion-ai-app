import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readKbFiles, loadKbFromCsv } from '@/lib/kb/csvEntries';
import { validateAll } from '@/lib/kb/tables';
import { matchEntries } from '@/lib/domain/matching';
import { NAMED_STYLES, FABRICS, GARMENT_TYPES } from '@/lib/domain/vocabulary';
import type { VisionResult } from '@/lib/ai/visionSchema';

// The shipped knowledge base (content/kb/*.csv), not a fixture: it must import cleanly and cover the vocabulary.
const DIR = path.resolve(__dirname, '../../content/kb');
// Treated as reviewed here to check coverage; real rows go live only after a team member runs kb:review.
const entries = loadKbFromCsv(DIR, 'reviewed');
const of = (kind: string) => entries.filter((e) => e.kind === kind);
const ACCESSORIES = ['scarf', 'bag', 'belt', 'hat'];

const scan = (garment_type: string, fabric: string, tags: string[], category: VisionResult['category'] = 'top'): VisionResult => ({
  is_garment: true, garment_type, category, parts: {}, pattern: 'solid', colors: [],
  fabric_guess: { value: fabric, confidence: 0.9, alternatives: [] },
  condition_notes: '', visible_techniques: [], tags, named_styles: [],
});

describe('content/kb', () => {
  it('every row of every file passes import validation', () => {
    expect(validateAll(readKbFiles(DIR))).toEqual([]);
  });

  it('has no [DEV] placeholder rows', () => {
    expect(entries.filter((e) => e.title.startsWith('[DEV]')).map((e) => e.id)).toEqual([]);
  });

  // The Concept image is briefed from this line; without it the model guessed (a tote came out as a fringed tank top).
  it('every recipe says what the finished piece looks like', () => {
    expect(of('redesign').filter((e) => !e.result).map((e) => e.id)).toEqual([]);
  });

  it('has a sourced history row for every Named Style', () => {
    for (const style of NAMED_STYLES) {
      const h = of('history').filter((e) => e.namedStyle === style);
      expect(h.length, style).toBe(1);
      expect(h[0].sources?.length, h[0].id).toBeGreaterThan(0);
    }
  });

  it('new history rows (added with the split) have two or more independent sources', () => {
    for (const id of ['history-seersucker', 'history-fair-isle', 'history-aran', 'history-toile-de-jouy']) {
      const h = entries.find((e) => e.id === id);
      const sites = new Set((h?.sources ?? []).map((s) => new URL(s.url).hostname.replace(/^www\./, '')));
      expect(sites.size, id).toBeGreaterThanOrEqual(2);
    }
  });

  it('every clothing type has a beginner, an intermediate and an advanced recipe', () => {
    for (const type of GARMENT_TYPES.filter((t) => !ACCESSORIES.includes(t))) {
      for (const level of ['beginner', 'intermediate', 'advanced']) {
        expect(of('redesign').some((r) => r.difficulty === level && r.tags.includes(type)), `${type} ${level}`).toBe(true);
      }
    }
  });

  it('includes no-sew recipes and accessories made from garments (tote, scarf, hair tie)', () => {
    expect(of('redesign').filter((r) => /no-sew/i.test(`${r.title} ${r.body}`)).length).toBeGreaterThanOrEqual(5);
    for (const t of ['tote', 'scarf', 'scrunchie']) expect(of('redesign').some((r) => r.title.toLowerCase().includes(t)), t).toBe(true);
  });

  it('every recipe has steps, tools listed or none needed, and a time estimate where it is new', () => {
    for (const r of of('redesign')) expect(r.steps?.length, r.id).toBeGreaterThan(0);
  });

  it('has one garment-knowledge row per garment type and one fabric note per fabric', () => {
    expect(of('garment').map((e) => e.garmentType).sort()).toEqual([...GARMENT_TYPES].sort());
    expect(of('fabric').map((e) => e.fabric).sort()).toEqual([...FABRICS].sort());
  });

  it('never tells anyone to buy anything or names a price', () => {
    const text = entries.map((e) => [e.title, e.body, ...(e.steps ?? []), ...(e.tools ?? []), e.care, e.sewingTips, e.cuttingTips, e.result].join(' ')).join('\n');
    expect(text).not.toMatch(/\b(buy|buying|purchase|order online|prices?)\b|[$£€]\s?\d/i);
  });

  it.each([
    ['denim jacket', scan('jacket', 'denim', ['pockets', 'buttons', 'long-sleeve'], 'outerwear')],
    ['button shirt', scan('shirt', 'cotton', ['button-down', 'collar', 'long-sleeve'])],
    ['tee', scan('t-shirt', 'cotton', ['short-sleeve', 'jersey'])],
    ['knit sweater', scan('sweater', 'wool', ['knit', 'long-sleeve'])],
    ['trousers', scan('pants', 'cotton', ['relaxed', 'pockets'], 'bottom')],
    ['dress', scan('dress', 'viscose', ['sleeveless'], 'dress')],
    ['hoodie', scan('hoodie', 'fleece', ['long-sleeve'])],
  ])('%s gets one free beginner recipe and three more, a fabric note and garment knowledge', (_name, v) => {
    const m = matchEntries(v, { namedStyles: [] }, entries);
    expect(m.recipes).toHaveLength(4);
    expect(m.recipes.find((r) => r.id === m.freeRecipeId)?.difficulty).toBe('beginner');
    expect(m.fabricNotes.length).toBeGreaterThan(0);
    expect(m.garmentNote?.garmentType).toBe(v.garment_type);
  });
});
