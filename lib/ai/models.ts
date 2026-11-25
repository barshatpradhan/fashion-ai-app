/**
 * Which AI models the app uses. Switch with ONE line in .env:
 *
 *   AI_PROFILE=prod   (default) the models the app was verified with
 *   AI_PROFILE=dev    cheaper while building: flash-lite text/vision, low-quality images
 *
 * Any single model can also be set on its own line, and that wins over the profile:
 *   GEMINI_VISION_MODEL, GEMINI_TEXT_MODEL, GEMINI_IMAGE_MODEL,
 *   OPENAI_IMAGE_EDIT_MODEL, OPENAI_IMAGE_TEXT_MODEL, IMAGE_QUALITY (low | medium | high)
 *
 * Read on every call, so a changed .env applies after the dev server reloads it (no code change).
 */

export type ImageQuality = 'low' | 'medium' | 'high';
export type ModelSet = {
  geminiVision: string;
  geminiText: string;
  /** Send thinkingBudget 0 (faster). flash-lite rejects the setting, so dev leaves it out. */
  geminiThinkingOff: boolean;
  geminiImage: string;
  /** Edits the user's photo into the Concept (keeps their print). */
  openaiImageEdit: string;
  /** Draws the Concept from text when no photo is left. */
  openaiImageText: string;
  imageQuality: ImageQuality;
};
export type AiProfile = 'dev' | 'prod';

export const PROFILES: Record<AiProfile, ModelSet> = {
  prod: {
    geminiVision: 'gemini-3.5-flash',
    geminiText: 'gemini-3.5-flash',
    geminiThinkingOff: true,
    geminiImage: 'gemini-2.5-flash-image',
    // Measured 2026-11-24: gpt-image-1.5 kept a printed tee's lettering in 10 s; gpt-image-2 took 91 s.
    openaiImageEdit: 'gpt-image-1.5',
    openaiImageText: 'gpt-image-2',
    imageQuality: 'medium',
  },
  dev: {
    // Checked live 2026-11-24: reads a garment photo into valid scan JSON in ~3.4 s.
    geminiVision: 'gemini-3.5-flash-lite',
    geminiText: 'gemini-3.5-flash-lite',
    geminiThinkingOff: false,
    geminiImage: 'gemini-2.5-flash-image',
    openaiImageEdit: 'gpt-image-1.5',
    openaiImageText: 'gpt-image-2',
    imageQuality: 'low',
  },
};

const QUALITIES: readonly ImageQuality[] = ['low', 'medium', 'high'];
type Env = Record<string, string | undefined>;
const val = (env: Env, key: string) => (env[key] ?? '').trim();

export function resolveModels(env: Env): { profile: AiProfile } & ModelSet {
  const raw = val(env, 'AI_PROFILE').toLowerCase() || 'prod';
  if (raw !== 'dev' && raw !== 'prod') throw new Error(`AI_PROFILE must be dev or prod (got "${raw}")`);
  const base = PROFILES[raw];
  const quality = val(env, 'IMAGE_QUALITY').toLowerCase();
  if (quality && !QUALITIES.includes(quality as ImageQuality)) {
    throw new Error(`IMAGE_QUALITY must be low, medium or high (got "${quality}")`);
  }
  return {
    profile: raw,
    geminiVision: val(env, 'GEMINI_VISION_MODEL') || base.geminiVision,
    geminiText: val(env, 'GEMINI_TEXT_MODEL') || base.geminiText,
    geminiThinkingOff: base.geminiThinkingOff,
    geminiImage: val(env, 'GEMINI_IMAGE_MODEL') || base.geminiImage,
    openaiImageEdit: val(env, 'OPENAI_IMAGE_EDIT_MODEL') || base.openaiImageEdit,
    openaiImageText: val(env, 'OPENAI_IMAGE_TEXT_MODEL') || base.openaiImageText,
    imageQuality: (quality as ImageQuality) || base.imageQuality,
  };
}

/** The models in use right now, from process.env. */
export function aiModels() {
  return resolveModels(process.env);
}

/** Gemini config fragment for "no thinking", only where the model accepts it. */
export const thinkingOff = (m: ModelSet) => (m.geminiThinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {});
