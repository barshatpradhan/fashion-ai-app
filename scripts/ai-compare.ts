/**
 * Compares OpenAI models per AI job on the local test photos (tests/fixtures/ai), through the same provider
 * code the app runs. Prints model ids, latency, checks passed and cost from the reported token usage; never
 * keys or full outputs. Outputs worth eyeballing (readings, guides, Concept images) go to --out.
 *   npm run ai:compare -- --jobs vision,label,guide,stylist,edit,text [--budget 2] [--out <dir>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import OpenAI from 'openai';
import { createOpenAiProvider, type OpenAiLike } from '@/lib/ai/providers/openai';
import { resolveModels, type Effort, type ModelSet, type TextJob } from '@/lib/ai/models';
import { requireAiKey } from '@/lib/env';
import type { VisionResult } from '@/lib/ai/visionSchema';
import {
  loadPhotos, loadKb, pickRecipe, CLOSET, visionChecks, labelChecks, guideChecks, looksChecks, isImage, timed, median,
  type Check, type Photo,
} from './aiFixtures';

// USD per 1M tokens, from https://developers.openai.com/api/docs/pricing (read 2026-11-29). [input, output]
const TEXT_PRICE: Record<string, [number, number]> = {
  'gpt-6-luna': [0.10, 0.50], 'gpt-6.1-terra': [1.00, 5.00], 'gpt-6.1-sol': [2.00, 10.00], 'gpt-5.6-luna': [0.20, 1.20],
  'gpt-5.4-mini': [0.75, 4.50], 'gpt-5.4-nano': [0.20, 1.25], 'gpt-5-mini': [0.25, 2.00], 'gpt-5-nano': [0.05, 0.40],
  'gpt-4.1-mini': [0.40, 1.60], 'gpt-4o-mini': [0.15, 0.60],
};
// [text input, image input, image output]
const IMAGE_PRICE: Record<string, [number, number, number]> = {
  'gpt-image-1-mini': [2, 2.5, 8], 'gpt-image-1.5': [5, 8, 32], 'gpt-image-2': [5, 8, 30],
  'gpt-image-2.5-flare': [5, 8, 30], 'gpt-image-2.5-sunburst': [5, 8, 30], 'gpt-image-2.6-flare': [5, 8, 30], 'gpt-image-2.6-sunburst': [5, 8, 30],
};

const CANDIDATES: Record<string, string[]> = {
  vision: (process.env.VISION_ONLY ?? 'gpt-6-luna@none,gpt-6-luna@low,gpt-5.4-mini@low,gpt-6.1-terra@low').split(','),
  label: ['gpt-6-luna@none', 'gpt-6-luna@low', 'gpt-5.4-nano@low'],
  guide: ['gpt-6-luna@low', 'gpt-6-luna@medium', 'gpt-5.4-mini@low', 'gpt-5.4-mini@medium', 'gpt-6.1-terra@low', 'gpt-6.1-sol@low'],
  stylist: ['gpt-6-luna@none', 'gpt-6-luna@low', 'gpt-5.4-nano@low'],
  edit: ['gpt-image-1.5', 'gpt-image-2.6-flare', 'gpt-image-2.5-flare'],
  text: ['gpt-image-1-mini', 'gpt-image-1.5', 'gpt-image-2.6-flare'],
};

const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const jobs = arg('jobs', 'vision,label,guide,stylist,edit,text').split(',');
const budget = Number(arg('budget', '2'));
const out = arg('out', join(process.cwd(), '.cache', 'ai-compare'));
mkdirSync(out, { recursive: true });

let spent = 0;
let lastCost = 0;
class OverBudget extends Error {}

/** Real client, recording each call's cost from the usage OpenAI reports. */
const real = new OpenAI({ apiKey: requireAiKey('OPENAI_API_KEY'), timeout: 120_000, maxRetries: 0 });
const recording: OpenAiLike = {
  responses: {
    create: (async (body: { model: string }) => {
      if (spent >= budget) throw new OverBudget(`budget $${budget} reached`);
      const res = await real.responses.create(body as never) as unknown as { usage?: { input_tokens?: number; output_tokens?: number } };
      const [pi, po] = TEXT_PRICE[body.model] ?? [NaN, NaN];
      lastCost = ((res.usage?.input_tokens ?? 0) * pi + (res.usage?.output_tokens ?? 0) * po) / 1e6;
      spent += lastCost || 0;
      return res;
    }) as unknown as OpenAiLike['responses']['create'],
  } as OpenAiLike['responses'],
  images: {
    edit: (async (body: { model: string }) => imageCost(body.model, await real.images.edit(body as never))) as unknown as OpenAiLike['images']['edit'],
    generate: (async (body: { model: string }) => imageCost(body.model, await real.images.generate(body as never))) as unknown as OpenAiLike['images']['generate'],
  } as OpenAiLike['images'],
};
function imageCost<T>(model: string, res: T): T {
  const u = (res as { usage?: { input_tokens_details?: { text_tokens?: number; image_tokens?: number }; output_tokens?: number } }).usage;
  const [pt, pi, po] = IMAGE_PRICE[model] ?? [NaN, NaN, NaN];
  lastCost = ((u?.input_tokens_details?.text_tokens ?? 0) * pt + (u?.input_tokens_details?.image_tokens ?? 0) * pi + (u?.output_tokens ?? 0) * po) / 1e6;
  spent += lastCost || 0;
  return res;
}

const base = resolveModels({ ...process.env, AI_PROFILE: 'prod' });
function providerFor(job: string, candidate: string) {
  const [model, effort] = candidate.split('@');
  const m: ModelSet = { ...base, openaiEffort: { ...base.openaiEffort } };
  const textKey = { vision: 'openaiVision', label: 'openaiLabel', guide: 'openaiGuide', stylist: 'openaiStylist' } as const;
  if (job in textKey) {
    (m as Record<string, unknown>)[textKey[job as TextJob]] = model;
    m.openaiEffort[job as TextJob] = (effort ?? 'low') as Effort;
  }
  if (job === 'edit') m.openaiImageEdit = model;
  if (job === 'text') m.openaiImageText = model;
  return createOpenAiProvider({ client: () => recording, models: () => m });
}

type Row = { job: string; candidate: string; latencies: number[]; costs: number[]; checks: Check[]; errors: string[] };
const rows: Row[] = [];
async function run(row: Row, fn: () => Promise<Check[] | null>, label: string) {
  const r = await timed(fn);
  if (r.error) {
    row.errors.push(`${label}: ${r.error}`);
    if (r.error.startsWith('OverBudget') || /budget/.test(r.error)) throw new OverBudget(r.error);
    return;
  }
  row.latencies.push(r.ms);
  row.costs.push(lastCost);
  row.checks.push(...(r.value ?? []));
  console.log(`  ${row.candidate.padEnd(22)} ${label.padEnd(16)} ${String(r.ms).padStart(6)} ms  $${lastCost.toFixed(4)}  ${(r.value ?? []).filter((c) => !c.pass).map((c) => `FAIL ${c.name}`).join(', ')}`);
}

/** Hand-checked readings, so guide and image candidates all get the same input. */
const GOLD: Record<string, VisionResult> = {
  'denim-jacket': {
    is_garment: true, image_quality: 'clear', garment_type: 'jacket', category: 'outerwear',
    parts: { collar: 'point collar', front: 'metal shank buttons', pockets: 'two flap chest pockets with buttons, two side welt pockets', patch: 'printed leather patch inside the back neck' },
    pattern: 'solid', colors: [{ name: 'dark indigo', hex: '#1E2235' }, { name: 'tan topstitching', hex: '#C08A4A' }],
    fabric_guess: { value: 'denim', confidence: 0.95, alternatives: [] }, condition_notes: 'Looks new; slight creasing.',
    visible_techniques: ['topstitching', 'flat-felled seams'], tags: ['jacket', 'denim', 'buttons', 'pockets', 'collar'], named_styles: [],
  },
  'striped-tee': {
    is_garment: true, image_quality: 'clear', garment_type: 'long-sleeve top', category: 'top',
    parts: { neckline: 'wide boat neck', sleeves: 'long sleeves', body: 'horizontal stripes all over' },
    pattern: 'horizontal stripes', colors: [{ name: 'white', hex: '#F4F4F2' }, { name: 'cobalt blue', hex: '#2F5FC4' }],
    fabric_guess: { value: 'cotton', confidence: 0.8, alternatives: ['jersey'] }, condition_notes: 'Good condition.',
    visible_techniques: [], tags: ['stripes', 'long-sleeve', 'cotton', 'breton-stripe'], named_styles: [{ style: 'breton-stripe', confidence: 0.9 }],
  },
};

async function main() {
  const { garments, label } = await loadPhotos();
  if (!garments.length) throw new Error('No photos in tests/fixtures/ai (see scripts/aiFixtures.ts).');
  const kb = loadKb();
  const photo = (name: string) => garments.find((g) => g.name === name) as Photo;
  console.log(`Photos: ${garments.map((g) => g.name).join(', ')}${label ? `, ${label.name}` : ''}. KB entries: ${kb.length}. Budget $${budget}.`);

  try {
    for (const job of jobs) {
      console.log(`\n== ${job}`);
      for (const candidate of CANDIDATES[job] ?? []) {
        const row: Row = { job, candidate, latencies: [], costs: [], checks: [], errors: [] };
        rows.push(row);
        const ai = providerFor(job, candidate);
        if (job === 'vision') {
          for (const g of garments) for (let i = 0; i < 3; i++) {
            await run(row, async () => {
              const v = await ai.analyzeImage(g.jpeg);
              if (i === 0) writeFileSync(join(out, `vision-${candidate}-${g.name}.json`), JSON.stringify(v, null, 1));
              return visionChecks(g.name, v);
            }, `${g.name} #${i + 1}`);
          }
        } else if (job === 'label' && label) {
          for (let i = 0; i < 3; i++) await run(row, async () => labelChecks(await ai.readCareLabel(label.jpeg)), `label #${i + 1}`);
        } else if (job === 'guide') {
          for (const name of Object.keys(GOLD)) {
            const pick = pickRecipe(GOLD[name], kb);
            if (!pick) continue;
            for (let i = 0; i < 3; i++) {
              await run(row, async () => {
                const g = await ai.writeGuide(GOLD[name], pick.recipe, pick.history);
                if (i === 0) writeFileSync(join(out, `guide-${candidate}-${name}.json`), JSON.stringify({ recipe: pick.recipe.title, history: pick.history.map((h) => h.id), ...g }, null, 1));
                return guideChecks(g, pick.history, pick.recipe);
              }, `${name} #${i + 1}`);
            }
          }
        } else if (job === 'stylist') {
          for (let i = 0; i < 3; i++) {
            await run(row, async () => {
              const raw = await ai.styleLooks(CLOSET, { styles: ['minimalist'], avoidColors: ['neon'], occasions: ['work'], climate: 'temperate' }, 'work');
              if (i === 0) writeFileSync(join(out, `looks-${candidate}.json`), JSON.stringify(raw, null, 1));
              return looksChecks(raw);
            }, `work #${i + 1}`);
          }
        } else if (job === 'edit' || job === 'text') {
          // Quality on both garments once; median latency from 3 runs on the striped tee.
          for (const [name, n] of [['striped-tee', 3], ['denim-jacket', 1]] as const) {
            const pick = pickRecipe(GOLD[name], kb);
            if (!pick) continue;
            for (let i = 0; i < n; i++) {
              await run(row, async () => {
                const png = job === 'edit' ? await ai.conceptImage(GOLD[name], pick.recipe, photo(name).jpeg) : await ai.conceptImageFromText(GOLD[name], pick.recipe);
                if (i === 0) writeFileSync(join(out, `${job}-${candidate}-${name}.png`), png);
                return [{ name: 'returns an image', pass: isImage(png) }];
              }, `${name} #${i + 1}`);
            }
          }
        }
      }
    }
  } catch (err) {
    if (!(err instanceof OverBudget)) throw err;
    console.log(`\nStopped: ${err.message}.`);
  }

  console.log('\n| Job | Candidate | Median ms | Max ms | Checks passed | Avg cost/call | Errors |\n|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const passed = r.checks.filter((c) => c.pass).length;
    const avg = r.costs.length ? r.costs.reduce((a, b) => a + b, 0) / r.costs.length : NaN;
    console.log(`| ${r.job} | ${r.candidate} | ${median(r.latencies)} | ${Math.max(...r.latencies, 0)} | ${passed}/${r.checks.length} | $${avg.toFixed(4)} | ${r.errors.length ? r.errors.join('; ').slice(0, 200) : ''} |`);
  }
  writeFileSync(join(out, 'results.json'), JSON.stringify(rows, null, 1));
  console.log(`\nSpent about $${spent.toFixed(3)} (from reported usage). Outputs in ${out}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : 'failed'); process.exit(1); });
