/**
 * Live smoke test: every AI job once, for the current AI_PROFILE, through the same functions the app calls.
 *   npm run ai:smoke                    (uses AI_PROFILE from .env)
 *   AI_PROFILE=dev npm run ai:smoke     (Gemini)   AI_PROFILE=prod npm run ai:smoke   (OpenAI)
 * Needs photos in tests/fixtures/ai (see scripts/aiFixtures.ts). Prints job, provider, model, latency and a
 * pass/fail per check; never keys or full outputs. Exits 1 if any check fails.
 */
import { analyzeImage, readCareLabel } from '@/lib/ai/vision';
import { writeGuide, styleLooks } from '@/lib/ai/writer';
import { aiProvider } from '@/lib/ai/provider';
import { aiModels, jobModel, type Job } from '@/lib/ai/models';
import { getEnvFor } from '@/lib/env';
import type { VisionResult } from '@/lib/ai/visionSchema';
import {
  loadPhotos, loadKb, pickRecipe, CLOSET, visionChecks, labelChecks, guideChecks, looksChecks, isImage, timed, type Check,
} from './aiFixtures';

let failed = 0;
function report(job: Job, label: string, ms: number, limitMs: number, checks: Check[], error?: string) {
  const { provider, model } = jobModel(job);
  const all = [...checks, { name: `under ${limitMs / 1000} s limit`, pass: !error && ms <= limitMs }];
  if (error) all.push({ name: error.slice(0, 120), pass: false });
  const bad = all.filter((c) => !c.pass);
  failed += bad.length;
  console.log(`${bad.length ? 'FAIL' : 'PASS'}  ${label.padEnd(26)} ${`${provider}/${model}`.padEnd(30)} ${String(ms).padStart(6)} ms`);
  for (const c of all) console.log(`        ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}`);
}

async function main() {
  const m = aiModels();
  const { AI_TIMEOUT_MS: textLimit, RENDER_TIMEOUT_MS: renderLimit } = getEnvFor(['AI_PROFILE', 'AI_TIMEOUT_MS', 'RENDER_TIMEOUT_MS']);
  console.log(`AI_PROFILE=${m.profile}: provider ${aiProvider().name}\n`);
  const { garments, label } = await loadPhotos();
  const photo = garments.find((g) => g.name === 'striped-tee') ?? garments[0];
  if (!photo) throw new Error('No garment photos in tests/fixtures/ai (see scripts/aiFixtures.ts).');
  const kb = loadKb();

  // 1. Garment reading
  const v = await timed(() => analyzeImage(photo.jpeg));
  report('vision', `analyzeImage (${photo.name})`, v.ms, textLimit, v.value ? visionChecks(photo.name, v.value) : [], v.error);
  const vision = v.value as VisionResult | undefined;

  // 2. Care label
  if (label) {
    const l = await timed(() => readCareLabel(label.jpeg));
    report('label', 'readCareLabel', l.ms, textLimit, l.value ? labelChecks(l.value) : [], l.error);
  } else {
    console.log('SKIP  readCareLabel: no care-label photo in tests/fixtures/ai');
  }

  const pick = vision ? pickRecipe(vision, kb) : null;
  if (!vision || !pick) {
    console.log('SKIP  guide and Concept: no garment reading to build on');
  } else {
    // 3. Guide
    const g = await timed(() => writeGuide(vision, pick.recipe, pick.history));
    report('guide', `writeGuide (${pick.recipe.id})`.slice(0, 26), g.ms, textLimit, g.value ? guideChecks(g.value, pick.history, pick.recipe) : [], g.error);

    // 5-6. Concept images: edit from the photo, and drawn from text
    const p = aiProvider();
    const e = await timed(() => p.conceptImage(vision, pick.recipe, photo.jpeg));
    report('conceptEdit', 'conceptImage (photo)', e.ms, renderLimit, e.value ? [{ name: 'returns an image', pass: isImage(e.value) }] : [], e.error);
    const t = await timed(() => p.conceptImageFromText(vision, pick.recipe));
    report('conceptText', 'conceptImageFromText', t.ms, renderLimit, t.value ? [{ name: 'returns an image', pass: isImage(t.value) }] : [], t.error);
  }

  // 4. Style me
  const s = await timed(() => styleLooks(CLOSET, { styles: ['minimalist'], avoidColors: ['neon'], occasions: ['work'], climate: 'temperate' }, 'work'));
  report('stylist', 'styleLooks (work)', s.ms, textLimit, s.value !== undefined ? looksChecks(s.value) : [], s.error);

  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : 'failed'); process.exit(1); });
