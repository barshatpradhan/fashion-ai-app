/**
 * Shared by scripts/ai-smoke.ts and scripts/ai-compare.ts: local test photos, the KB the app ships with, and
 * the checks each AI job must pass. Photos live in tests/fixtures/ai/ (git-ignored; no photos of people):
 *   denim-jacket.*, white-tee.*, striped-tee.*, blue-dress.*  garments, each with an expected reading below
 *   care-label.*                                a printed care label
 * Photos are turned into what the app sends: JPEG, longest side 1024 px (the browser's prepareImage).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { parseKbCsv, toDbRow } from '@/lib/kb/importRows';
import { matchEntries } from '@/lib/domain/matching';
import { confirmedFromCorrections } from '@/lib/domain/corrections';
import { validateLooks } from '@/lib/domain/outfits';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { CareLabel, GuideBody } from '@/lib/ai/prompts';
import type { Garment, KbEntry } from '@/lib/domain/types';

export const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'ai');

/** What a correct reading of each photo must contain (judged by a person beforehand, from the photo). */
export const EXPECTED: Record<string, { type: RegExp; category: string; fabric: string[]; colour: RegExp; pattern: RegExp; style?: string }> = {
  'denim-jacket': { type: /jacket/i, category: 'outerwear', fabric: ['denim'], colour: /navy|indigo|blue/i, pattern: /solid|plain|none|denim|twill/i },
  'white-tee': { type: /t-?shirt|tee/i, category: 'top', fabric: ['cotton', 'jersey', 'knit'], colour: /white/i, pattern: /solid|plain|none/i },
  'blue-dress': { type: /dress/i, category: 'dress', fabric: ['satin', 'viscose', 'rayon', 'polyester', 'polyester blend', 'silk', 'chiffon'], colour: /blue/i, pattern: /solid|plain|none/i },
  'striped-tee': { type: /shirt|top|tee|sweater/i, category: 'top', fabric: ['cotton', 'jersey', 'knit'], colour: /blue/i, pattern: /strip/i, style: 'breton-stripe' },
};
export const LABEL_MUST_READ = ['100% ORGANIC COTTON', 'MACHINE WASH WARM', 'DO NOT BLEACH', 'TUMBLE DRY MEDIUM', 'HOT IRON IF NEEDED'];

export type Photo = { name: string; jpeg: Uint8Array };

async function toJpeg(path: string, max = 1024): Promise<Uint8Array> {
  const out = await sharp(path).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  return new Uint8Array(out);
}

export async function loadPhotos(): Promise<{ garments: Photo[]; label: Photo | null }> {
  let files: string[] = [];
  try {
    files = readdirSync(FIXTURES).filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f)).sort();
  } catch {
    // no folder: reported by the caller
  }
  const garments: Photo[] = [];
  let label: Photo | null = null;
  for (const f of files) {
    const name = f.replace(/\.[^.]+$/, '');
    if (/label/i.test(name)) label ??= { name, jpeg: await toJpeg(join(FIXTURES, f), 1600) };
    else garments.push({ name, jpeg: await toJpeg(join(FIXTURES, f)) });
  }
  return { garments, label };
}

/** The KB as shipped in content/kb/entries.csv, every entry treated as reviewed. */
export function loadKb(): KbEntry[] {
  const rows = parseKbCsv(readFileSync(join(process.cwd(), 'content', 'kb', 'entries.csv'), 'utf8'));
  return rows.map((r) => {
    const d = toDbRow(r);
    return {
      id: d.slug, kind: d.kind as KbEntry['kind'], title: d.title, body: d.body ?? '', tags: d.tags,
      difficulty: (d.difficulty ?? undefined) as KbEntry['difficulty'], tools: d.tools ? d.tools.split(',').map((t) => t.trim()) : undefined,
      steps: d.steps ?? undefined, sources: (d.sources ?? undefined) as KbEntry['sources'], result: d.result ?? undefined, status: 'reviewed',
    };
  });
}

/** The recipe and history the app itself would pick for this reading. */
export function pickRecipe(v: VisionResult, kb: KbEntry[]): { recipe: KbEntry; history: KbEntry[] } | null {
  const m = matchEntries(v, confirmedFromCorrections([]), kb);
  const recipe = m.recipes[0] ?? kb.find((e) => e.kind === 'redesign');
  return recipe ? { recipe, history: m.history } : null;
}

/** A small closet for Style me, built from fixed garments (ids are what the checks look for). */
export const CLOSET: Garment[] = [
  { id: 'g-denim-jacket', name: 'Raw denim jacket', category: 'clothing', status: 'active', isUpcycled: false, tags: ['jacket', 'denim'], cutoutPath: '', imageKind: 'photo' },
  { id: 'g-white-tee', name: 'White t-shirt', category: 'clothing', status: 'active', isUpcycled: false, tags: ['t-shirt', 'cotton'], cutoutPath: '', imageKind: 'photo' },
  { id: 'g-breton', name: 'Breton stripe top', category: 'clothing', status: 'active', isUpcycled: true, tags: ['breton-stripe', 'long-sleeve'], cutoutPath: '', imageKind: 'photo' },
  { id: 'g-black-jeans', name: 'Black jeans', category: 'clothing', status: 'active', isUpcycled: false, tags: ['jeans', 'denim'], cutoutPath: '', imageKind: 'photo' },
  { id: 'g-wool-skirt', name: 'Grey wool skirt', category: 'clothing', status: 'active', isUpcycled: false, tags: ['skirt', 'wool'], cutoutPath: '', imageKind: 'photo' },
  { id: 'g-tote', name: 'Canvas tote', category: 'accessory', status: 'active', isUpcycled: false, tags: ['bag'], cutoutPath: '', imageKind: 'photo' },
];

export type Check = { name: string; pass: boolean };
const check = (name: string, pass: boolean): Check => ({ name, pass });

const HEX = /^#?[0-9a-f]{6}$/i;
const URL_RE = /https?:\/\/|www\./i;
const SHOPPING = /\b(buy|shop|store|purchase|brand)\b/i;

export function visionChecks(photo: string, v: VisionResult): Check[] {
  const e = EXPECTED[photo];
  const base = [
    check('is a garment', v.is_garment === true),
    check('colours have hex', v.colors.length > 0 && v.colors.every((c) => HEX.test(c.hex))),
    check('parts listed', Object.keys(v.parts).length > 0),
  ];
  if (!e) return base;
  return [
    ...base,
    check('garment type', e.type.test(v.garment_type)),
    check('category', v.category === e.category),
    check('fabric', e.fabric.includes(v.fabric_guess.value)),
    check('colour', v.colors.some((c) => e.colour.test(c.name))),
    check('pattern', e.pattern.test(v.pattern)),
    ...(e.style ? [check(`named style ${e.style}`, v.named_styles.some((s) => s.style === e.style))] : []),
  ];
}

export function labelChecks(l: CareLabel): Check[] {
  const text = l.text.toUpperCase().replace(/\s+/g, ' ');
  return [
    check('fabric cotton', l.fabric === 'cotton'),
    ...LABEL_MUST_READ.map((t) => check(`reads "${t}"`, text.includes(t))),
  ];
}

const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{5,}/g) ?? []).map((w) => w.replace(/(ing|ed|es|s)$/, '')));
export function recipeOverlap(recipe: KbEntry, steps: string[]): number {
  const want = words((recipe.steps ?? []).join(' '));
  if (!want.size) return 1;
  const got = words(steps.join(' '));
  return [...want].filter((w) => got.has(w)).length / want.size;
}

export function guideChecks(g: GuideBody, history: KbEntry[], recipe: KbEntry): Check[] {
  const all = [...g.steps, ...g.tools].join('\n');
  const allowed = new Set(history.map((h) => h.id));
  const recipeSteps = recipe.steps?.length ?? 3;
  return [
    // Follows the recipe: at least as many steps as the KB recipe (capped at 3), not a summary of the garment.
    check('covers the recipe steps', g.steps.length >= Math.min(3, recipeSteps)),
    check('tools match the recipe', (recipe.tools?.length ?? 0) === 0 || g.tools.length > 0),
    // Uses the recipe's own actions: at least 40% of its content words (5+ letters) appear in the steps.
    check('follows the recipe', recipeOverlap(recipe, g.steps) >= 0.4),
    check('no links', !URL_RE.test(all)),
    check('no shopping/brands', !SHOPPING.test(all)),
    check('history refs only from the KB', g.historyRefs.every((id) => allowed.has(id))),
    // Nothing invented: with no history entries given, the guide must not tell any history.
    ...(history.length ? [] : [check('no invented history', !/\b(century|history|originat|invented|tradition|decade|19\d0s|18\d0s)\b/i.test(all))]),
  ];
}

export function looksChecks(raw: unknown): Check[] {
  const valid = validateLooks(raw, CLOSET);
  const list = (raw as { looks?: { garmentIds?: unknown }[] } | null)?.looks ?? [];
  const ids = new Set(CLOSET.map((g) => g.id));
  return [
    check('3 looks', list.length === 3),
    check('only closet ids', list.every((l) => Array.isArray(l.garmentIds) && l.garmentIds.every((id) => ids.has(id as string)))),
    check('all looks valid', valid.length === list.length && valid.length > 0),
  ];
}

export const isPng = (b: Uint8Array) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
export const isImage = (b: Uint8Array) => isPng(b) || (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x52 && b[1] === 0x49);

export async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value?: T; error?: string }> {
  const t = performance.now();
  try {
    const value = await fn();
    return { ms: Math.round(performance.now() - t), value };
  } catch (err) {
    const e = err as { name?: string; status?: number; message?: string };
    // Never the full error object: it can carry request headers.
    return { ms: Math.round(performance.now() - t), error: `${e.name ?? 'Error'}${e.status ? ` ${e.status}` : ''}: ${String(e.message ?? '').slice(0, 160)}` };
  }
}

export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN;
};
