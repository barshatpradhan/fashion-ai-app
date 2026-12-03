import { z } from 'zod';
import { NAMED_STYLES, GENERIC_TAGS, FIBRES, FABRICS } from '@/lib/domain/vocabulary';

export class VisionParseError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'VisionParseError';
  }
}

// The vision step must not emit history or origin claims.
const BANNED_KEYS = new Set(['history', 'origin']);

export const CATEGORIES = ['top', 'bottom', 'dress', 'outerwear', 'accessory', 'other'] as const;
/** Whether the photo is sharp and bright enough to read; anything but clear is rejected with photo_unclear. */
export const IMAGE_QUALITIES = ['clear', 'blurry', 'too_dark'] as const;
export type ImageQuality = (typeof IMAGE_QUALITIES)[number];
type Category = (typeof CATEGORIES)[number];

const namedStyleSet = new Set<string>(NAMED_STYLES);
const tagSet = new Set<string>([...NAMED_STYLES, ...GENERIC_TAGS]);
const fibreSet = new Set<string>(FIBRES);
/** Longest free-text fabric name kept from an off-list reading. */
const SEEN_AS_MAX = 40;

// ---- Lenient coercion: models drift on case, nulls and nesting; a first live scan must not fail on that.

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const lc = (v: string) => v.trim().toLowerCase();

/** Strings and numbers become trimmed strings; anything else becomes ''. */
const text = z.unknown().transform((v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''));

/** A list of strings: null/non-array -> [], non-string items dropped. */
const stringList = z.unknown().transform((v) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : []);

const confidence = z.unknown().transform((v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
});

/** Vocabulary lookup tolerant of case, padding and spaces instead of hyphens ("Breton Stripe"). */
function inVocab(raw: string, vocab: Set<string>): string | null {
  const v = lc(raw);
  if (vocab.has(v)) return v;
  const hyphen = v.replace(/\s+/g, '-');
  return vocab.has(hyphen) ? hyphen : null;
}

/** A part value as one short string: primitives as-is, flat lists/objects joined, deeper nesting dropped. */
function partText(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() || null;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const items = Array.isArray(v) ? v : isObj(v) ? Object.values(v) : null;
  if (!items) return null;
  const flat = items.filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => String(x).trim()).filter(Boolean);
  return flat.length ? flat.join(', ') : null;
}

const booleanish = z.preprocess(
  (v) => (typeof v === 'string' && ['true', 'false'].includes(lc(v)) ? lc(v) === 'true' : v),
  z.boolean(),
);

export const visionSchema = z
  .object({
    is_garment: booleanish,
    garment_type: text,
    category: z.unknown().transform((v): Category => {
      const c = typeof v === 'string' ? lc(v) : '';
      return (CATEGORIES as readonly string[]).includes(c) ? (c as Category) : 'other';
    }),
    parts: z.unknown().transform((p) => {
      if (!isObj(p)) return {} as Record<string, string>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(p)) {
        if (BANNED_KEYS.has(k.toLowerCase())) continue;
        const t = partText(v);
        if (t) out[k] = t;
      }
      return out;
    }),
    pattern: text,
    colors: z.unknown().transform((v) => {
      if (!Array.isArray(v)) return [] as { name: string; hex: string }[];
      return v.flatMap((c) => {
        if (typeof c === 'string' && c.trim()) return [{ name: c.trim(), hex: '' }];
        if (isObj(c) && typeof c.name === 'string' && c.name.trim()) {
          return [{ name: c.name.trim(), hex: typeof c.hex === 'string' ? c.hex.trim() : '' }];
        }
        return [];
      });
    }),
    fabric_guess: z.unknown().transform((v) => {
      const f = isObj(v) ? v : {};
      return {
        value: typeof f.value === 'string' ? lc(f.value) : '',
        confidence: confidence.parse(f.confidence),
        alternatives: stringList.parse(f.alternatives).map(lc),
      };
    }),
    // Absent on scans stored before 2026-11-30 (one word held fibre or fabric; see lib/domain/material.ts).
    fibre_guess: z.unknown().optional().transform((v) => {
      if (v === undefined) return undefined;
      const f = isObj(v) ? v : {};
      const value = typeof f.value === 'string' ? lc(f.value) : '';
      return {
        value: fibreSet.has(value) ? value : '',
        confidence: confidence.parse(f.confidence),
        alternatives: stringList.parse(f.alternatives).map(lc).filter((a) => fibreSet.has(a)),
      };
    }),
    // The AI's own name for a fabric that is not on the list; '' when it is.
    fabric_seen_as: z.unknown().optional().transform((v) =>
      v === undefined ? undefined : typeof v === 'string' ? lc(v).slice(0, SEEN_AS_MAX) : ''),
    condition_notes: text,
    visible_techniques: stringList,
    tags: z.unknown().transform((v) => {
      const out: string[] = [];
      for (const t of stringList.parse(v)) {
        const hit = inVocab(t, tagSet);
        if (hit && !out.includes(hit)) out.push(hit);
      }
      return out;
    }),
    // Missing on scans stored before this field existed: treat those as clear.
    image_quality: z.unknown().optional().transform((v): ImageQuality => {
      const q = typeof v === 'string' ? lc(v) : '';
      return (IMAGE_QUALITIES as readonly string[]).includes(q) ? (q as ImageQuality) : 'clear';
    }),
    // Part of the garment is missing from view (cut off, or hidden by arms or another garment). Absent on scans
    // stored before 2026-12-03: those read as false.
    incomplete: z.unknown().optional().transform((v) => v === true || (typeof v === 'string' && lc(v) === 'true')),
    named_styles: z.unknown().transform((v) => {
      if (!Array.isArray(v)) return [] as { style: string; confidence: number }[];
      return v.flatMap((s) => {
        if (!isObj(s) || typeof s.style !== 'string') return [];
        const style = inVocab(s.style, namedStyleSet);
        return style ? [{ style, confidence: confidence.parse(s.confidence) }] : [];
      });
    }),
  })
  .strip();

export type FibreGuess = { value: string; confidence: number; alternatives: string[] };

export type VisionResult = Omit<z.infer<typeof visionSchema>, 'named_styles' | 'image_quality' | 'fibre_guess' | 'fabric_seen_as' | 'incomplete'> & {
  /** Set on scans from 2026-11-30; value '' when the AI's fibre was not on the list. */
  fibre_guess?: FibreGuess;
  /** The AI's own name for an off-list fabric ('' when on the list); absent on older scans. */
  fabric_seen_as?: string;
  named_styles: { style: (typeof NAMED_STYLES)[number]; confidence: number }[];
  /** Always set by parseVision; absent on scans stored before the field existed (read as clear). */
  image_quality?: ImageQuality;
  /** Always set by parseVision (false on scans stored before 2026-12-03): part of the garment is missing from view. */
  incomplete?: boolean;
};

/** JSON Schema sent to Gemini (responseJsonSchema) so the model returns the right shape in the first place. */
export const VISION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    is_garment: { type: 'boolean' },
    image_quality: { type: 'string', enum: [...IMAGE_QUALITIES] },
    garment_type: { type: 'string' },
    category: { type: 'string', enum: [...CATEGORIES] },
    parts: { type: 'object', additionalProperties: { type: 'string' } },
    pattern: { type: 'string' },
    colors: {
      type: 'array',
      items: { type: 'object', properties: { name: { type: 'string' }, hex: { type: 'string' } }, required: ['name', 'hex'] },
    },
    fabric_guess: {
      type: 'object',
      properties: {
        value: { type: 'string', enum: [...FABRICS] },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
        alternatives: { type: 'array', items: { type: 'string' } },
      },
      required: ['value', 'confidence', 'alternatives'],
    },
    fibre_guess: {
      type: 'object',
      properties: {
        value: { type: 'string', enum: [...FIBRES] },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
        alternatives: { type: 'array', items: { type: 'string', enum: [...FIBRES] } },
      },
      required: ['value', 'confidence', 'alternatives'],
    },
    fabric_seen_as: { type: 'string' },
    condition_notes: { type: 'string' },
    visible_techniques: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string', enum: [...tagSet] } },
    incomplete: { type: 'boolean' },
    named_styles: {
      type: 'array',
      items: {
        type: 'object',
        properties: { style: { type: 'string', enum: [...NAMED_STYLES] }, confidence: { type: 'number', minimum: 0, maximum: 1 } },
        required: ['style', 'confidence'],
      },
    },
  },
  required: [
    'is_garment', 'image_quality', 'garment_type', 'category', 'parts', 'pattern', 'colors', 'fabric_guess',
    'fibre_guess', 'fabric_seen_as', 'condition_notes', 'visible_techniques', 'tags', 'incomplete', 'named_styles',
  ],
} as const;

export function parseVision(raw: unknown): VisionResult {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch (cause) {
      throw new VisionParseError('Vision output is not valid JSON', { cause });
    }
  }
  const res = visionSchema.safeParse(data);
  if (!res.success) throw new VisionParseError(`Vision output failed schema: ${res.error.message}`, { cause: res.error });
  return res.data as VisionResult;
}
