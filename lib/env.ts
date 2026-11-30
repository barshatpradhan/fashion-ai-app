import { z } from 'zod';

const shape = z.object({
  SUPABASE_URL: z.string().min(1),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  /** prod: OpenAI for every AI job; dev: Gemini for every AI job (lib/ai/models.ts). */
  AI_PROFILE: z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), z.enum(['dev', 'prod'])).default('prod'),
  /** Required when AI_PROFILE=dev. */
  GEMINI_API_KEY: z.string().min(1).optional(),
  /** Required when AI_PROFILE=prod. */
  OPENAI_API_KEY: z.string().min(1).optional(),
  DEMO_KEY: z.string().min(1),
  DEMO_USER_ID: z.string().min(1),
  /** Single text/vision calls were measured spiking near 20 s; the AI routes allow 60 s. */
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  /** Image generation routinely exceeds the text timeout; stays under the route's 60 s maxDuration. */
  RENDER_TIMEOUT_MS: z.coerce.number().int().positive().default(50000),
});

export type Env = z.infer<typeof shape>;
export type EnvKey = keyof Env;

/** The API key each profile's provider needs. */
export const KEY_FOR_PROFILE = { prod: 'OPENAI_API_KEY', dev: 'GEMINI_API_KEY' } as const;

/** Only the key the profile uses is required; the message names it and never echoes any value. */
function aiKeyRule(v: Partial<Env>, ctx: z.RefinementCtx) {
  if (!v.AI_PROFILE) return;
  const key = KEY_FOR_PROFILE[v.AI_PROFILE];
  if (!v[key]) {
    ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when AI_PROFILE is ${v.AI_PROFILE}` });
  }
}

function validate<T>(schema: z.ZodType<T>, raw: Record<string, string | undefined>): T {
  // Treat empty strings (e.g. blank lines in .env) as unset.
  const cleaned: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(raw)) cleaned[k] = v === '' ? undefined : v;
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const detail = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment: ${detail}`);
  }
  return result.data;
}

/** Full validation: every variable the running app needs. */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  return validate(shape.superRefine(aiKeyRule), raw);
}

/**
 * Per-use validation: only the listed keys are required (scripts such as kb:import or seed:demo must not
 * demand AI or demo keys they never use). Asking for AI_PROFILE also checks that profile's API key.
 */
export function parseEnvFor<K extends EnvKey>(raw: Record<string, string | undefined>, keys: readonly K[]): Pick<Env, K> {
  const pickKeys: EnvKey[] = [...keys];
  if (pickKeys.includes('AI_PROFILE')) {
    for (const k of Object.values(KEY_FOR_PROFILE)) if (!pickKeys.includes(k)) pickKeys.push(k);
  }
  const mask = Object.fromEntries(pickKeys.map((k) => [k, true])) as Record<EnvKey, true>;
  const picked = validate(shape.pick(mask).superRefine(aiKeyRule), raw) as Partial<Env>;
  // Return only what was asked for (the API keys may have been added just for the rule).
  return Object.fromEntries(keys.map((k) => [k, picked[k]])) as Pick<Env, K>;
}

let cached: Env | undefined;

/**
 * The API key an AI client needs. Throws a clear error naming the key (and the profile that needs it)
 * when it is missing; the value itself is never logged or included in any message.
 */
export function requireAiKey(key: 'OPENAI_API_KEY' | 'GEMINI_API_KEY'): string {
  const value = (cached?.[key] ?? process.env[key] ?? '').trim();
  if (!value) {
    const profile = key === 'OPENAI_API_KEY' ? 'prod' : 'dev';
    throw new Error(`${key} is required when AI_PROFILE is ${profile}. Add it to .env (or switch AI_PROFILE).`);
  }
  return value;
}

/** Lazy, cached access: importing this module never throws. */
export function getEnv(): Env {
  return (cached ??= parseEnv(process.env));
}

/** Lazy, per-use access: validates only `keys` (served from the full cache when the app already validated it). */
export function getEnvFor<K extends EnvKey>(keys: readonly K[]): Pick<Env, K> {
  return cached ?? parseEnvFor(process.env, keys);
}

/** Lazy proxy: validates on first property access, not on import. */
export const env: Env = new Proxy({} as Env, {
  get: (_t, prop) => getEnv()[prop as keyof Env],
});
