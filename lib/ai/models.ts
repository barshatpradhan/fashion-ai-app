/**
 * Which AI answers, and with which model. Switch with ONE line in .env:
 *
 *   AI_PROFILE=prod   (default) OpenAI for every job, each with the model chosen for it (docs/ai-models.md)
 *   AI_PROFILE=dev    Gemini for every job (cheap while building)
 *
 * Any single model can also be set on its own line, and that wins over the profile:
 *   OpenAI: OPENAI_VISION_MODEL, OPENAI_LABEL_MODEL, OPENAI_GUIDE_MODEL, OPENAI_STYLIST_MODEL,
 *           OPENAI_IMAGE_EDIT_MODEL, OPENAI_IMAGE_TEXT_MODEL, OPENAI_REASONING_EFFORT (all text jobs)
 *   Gemini: GEMINI_VISION_MODEL, GEMINI_TEXT_MODEL, GEMINI_IMAGE_MODEL
 *   Both:   IMAGE_QUALITY (low | medium | high)
 *
 * Read on every call, so a changed .env applies after the dev server reloads it (no code change).
 */

export type Provider = 'gemini' | 'openai';
export type ImageQuality = 'low' | 'medium' | 'high';
export type Effort = 'none' | 'minimal' | 'low' | 'medium' | 'high';
export type TextJob = 'vision' | 'label' | 'guide' | 'stylist';
export type Job = TextJob | 'conceptEdit' | 'conceptText';

export type ModelSet = {
  provider: Provider;
  geminiVision: string;
  geminiText: string;
  geminiImage: string;
  openaiVision: string;
  openaiLabel: string;
  openaiGuide: string;
  openaiStylist: string;
  /** Reasoning effort per text job: the lowest that keeps quality (latency matters on stage). */
  openaiEffort: Record<TextJob, Effort>;
  /** Edits the user's photo into the Concept (keeps their print). */
  openaiImageEdit: string;
  /** Draws the Concept from text when no photo is left. */
  openaiImageText: string;
  imageQuality: ImageQuality;
};
export type AiProfile = 'dev' | 'prod';

const GEMINI_DEV = {
  // Checked live 2026-11-24: reads a garment photo into valid scan JSON in ~3.4 s.
  geminiVision: 'gemini-3.5-flash-lite',
  geminiText: 'gemini-3.5-flash-lite',
  geminiImage: 'gemini-2.5-flash-image',
};

/** Chosen by measurement on 2026-11-29: see docs/ai-models.md for the comparison and reasons. */
const OPENAI_PROD = {
  // Every check on 4 garments x 3 runs (type, fabric, hex colours, pattern, Named Style); median 2.6 s, ~$0.0003.
  openaiVision: 'gpt-6-luna',
  // Read every line of the care label exactly; median 1.8 s, ~$0.0002.
  openaiLabel: 'gpt-6-luna',
  // gpt-6-luna ignored the recipe on a no-sew guide (at low and medium effort); gpt-5.4-mini followed it every
  // time at medium. Median 2.4 s, ~$0.003.
  openaiGuide: 'gpt-5.4-mini',
  // Only closet ids, upcycled piece in every Look (gpt-5.4-nano broke that rule); median 1.7 s, ~$0.0001.
  openaiStylist: 'gpt-6-luna',
  openaiEffort: { vision: 'none', label: 'none', guide: 'medium', stylist: 'none' } as Record<TextJob, Effort>,
  // Kept the photo's stripes, denim, leather patch and printed lettering as well as gpt-image-1.5 (the
  // 2026-11-24 incumbent) in about half the time: median 6.5 s vs 14.6 s, ~$0.05 vs ~$0.09.
  openaiImageEdit: 'gpt-image-2.6-flare',
  // gpt-image-2 took ~91 s (over the render limit); 2.6-flare draws in ~5.8 s and invented the least lettering.
  openaiImageText: 'gpt-image-2.6-flare',
};

export const PROFILES: Record<AiProfile, ModelSet> = {
  prod: { provider: 'openai', ...GEMINI_DEV, ...OPENAI_PROD, imageQuality: 'medium' },
  dev: { provider: 'gemini', ...GEMINI_DEV, ...OPENAI_PROD, imageQuality: 'low' },
};

const QUALITIES: readonly ImageQuality[] = ['low', 'medium', 'high'];
const EFFORTS: readonly Effort[] = ['none', 'minimal', 'low', 'medium', 'high'];
type Env = Record<string, string | undefined>;
const val = (env: Env, key: string) => (env[key] ?? '').trim();

export function resolveProfile(env: Env): AiProfile {
  const raw = val(env, 'AI_PROFILE').toLowerCase() || 'prod';
  if (raw !== 'dev' && raw !== 'prod') throw new Error(`AI_PROFILE must be dev or prod (got "${raw}")`);
  return raw;
}

export function resolveModels(env: Env): { profile: AiProfile } & ModelSet {
  const profile = resolveProfile(env);
  const base = PROFILES[profile];
  const quality = val(env, 'IMAGE_QUALITY').toLowerCase();
  if (quality && !QUALITIES.includes(quality as ImageQuality)) {
    throw new Error(`IMAGE_QUALITY must be low, medium or high (got "${quality}")`);
  }
  const effort = val(env, 'OPENAI_REASONING_EFFORT').toLowerCase();
  if (effort && !EFFORTS.includes(effort as Effort)) {
    throw new Error(`OPENAI_REASONING_EFFORT must be one of ${EFFORTS.join(', ')} (got "${effort}")`);
  }
  const openaiEffort = effort
    ? { vision: effort, label: effort, guide: effort, stylist: effort } as Record<TextJob, Effort>
    : { ...base.openaiEffort };
  return {
    profile,
    provider: base.provider,
    geminiVision: val(env, 'GEMINI_VISION_MODEL') || base.geminiVision,
    geminiText: val(env, 'GEMINI_TEXT_MODEL') || base.geminiText,
    geminiImage: val(env, 'GEMINI_IMAGE_MODEL') || base.geminiImage,
    openaiVision: val(env, 'OPENAI_VISION_MODEL') || base.openaiVision,
    openaiLabel: val(env, 'OPENAI_LABEL_MODEL') || base.openaiLabel,
    openaiGuide: val(env, 'OPENAI_GUIDE_MODEL') || base.openaiGuide,
    openaiStylist: val(env, 'OPENAI_STYLIST_MODEL') || base.openaiStylist,
    openaiEffort,
    openaiImageEdit: val(env, 'OPENAI_IMAGE_EDIT_MODEL') || base.openaiImageEdit,
    openaiImageText: val(env, 'OPENAI_IMAGE_TEXT_MODEL') || base.openaiImageText,
    imageQuality: (quality as ImageQuality) || base.imageQuality,
  };
}

/** The models in use right now, from process.env. */
export function aiModels() {
  return resolveModels(process.env);
}

/** Which provider and model answer a job: recorded with every AI output (ai_outputs). */
export function jobModel(job: Job, m: ModelSet = aiModels()): { provider: Provider; model: string } {
  if (m.provider === 'gemini') {
    const model = job === 'vision' || job === 'label' ? m.geminiVision
      : job === 'guide' || job === 'stylist' ? m.geminiText : m.geminiImage;
    return { provider: 'gemini', model };
  }
  const model = {
    vision: m.openaiVision, label: m.openaiLabel, guide: m.openaiGuide, stylist: m.openaiStylist,
    conceptEdit: m.openaiImageEdit, conceptText: m.openaiImageText,
  }[job];
  return { provider: 'openai', model };
}

/**
 * Gemini config fragment for "no thinking" (faster; describing or adapting given text needs none), only
 * where the model accepts it: flash-lite rejects thinkingConfig (400 INVALID_ARGUMENT, checked live 2026-11-24).
 */
export const thinkingOff = (model: string) => (/flash-lite/.test(model) ? {} : { thinkingConfig: { thinkingBudget: 0 } });
