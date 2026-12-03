/**
 * Strict JSON schemas for OpenAI structured outputs. Strict mode needs every object closed
 * (additionalProperties: false) with every property required, and has no free-form maps, so `parts`
 * travels as a list and is turned back into the object the rest of the app reads. Our zod checks in
 * lib/ai/prompts.ts still run on every answer.
 */
import { CATEGORIES, IMAGE_QUALITIES } from '@/lib/ai/visionSchema';
import { NAMED_STYLES, GENERIC_TAGS, FIBRES, FABRICS } from '@/lib/domain/vocabulary';

const str = { type: 'string' } as const;
const strList = { type: 'array', items: str } as const;
const closed = <P extends Record<string, unknown>>(properties: P) =>
  ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false }) as const;

export const OPENAI_VISION_SCHEMA = closed({
  is_garment: { type: 'boolean' },
  image_quality: { type: 'string', enum: [...IMAGE_QUALITIES] },
  garment_type: str,
  category: { type: 'string', enum: [...CATEGORIES] },
  parts: { type: 'array', items: closed({ part: str, description: str }) },
  pattern: str,
  colors: { type: 'array', items: closed({ name: str, hex: str }) },
  fabric_guess: closed({ value: { type: 'string', enum: [...FABRICS] }, confidence: { type: 'number' }, alternatives: strList }),
  fibre_guess: closed({ value: { type: 'string', enum: [...FIBRES] }, confidence: { type: 'number' }, alternatives: { type: 'array', items: { type: 'string', enum: [...FIBRES] } } }),
  fabric_seen_as: str,
  condition_notes: str,
  visible_techniques: strList,
  tags: { type: 'array', items: { type: 'string', enum: [...new Set([...NAMED_STYLES, ...GENERIC_TAGS])] } },
  incomplete: { type: 'boolean' },
  named_styles: { type: 'array', items: closed({ style: { type: 'string', enum: [...NAMED_STYLES] }, confidence: { type: 'number' } }) },
});

/** `parts` back from a list of {part, description} to the {name: description} object the app stores. */
export function fromOpenAiVision(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.parts)) return r;
  const parts: Record<string, string> = {};
  for (const p of r.parts) {
    if (p && typeof p === 'object' && typeof (p as { part?: unknown }).part === 'string') {
      parts[(p as { part: string }).part] = String((p as { description?: unknown }).description ?? '');
    }
  }
  return { ...r, parts };
}

export const OPENAI_CARE_SCHEMA = closed({
  is_label: { type: 'boolean' },
  composition: { type: 'array', items: closed({ fibre: str, percent: { type: ['number', 'null'] } }) },
  text: str,
});

export const OPENAI_GUIDE_SCHEMA = closed({ steps: strList, tools: strList, historyRefs: strList });

/** garmentIds may only name garments in this closet: the model cannot return any other id. */
export function openaiLooksSchema(closetIds: string[]) {
  return closed({
    looks: {
      type: 'array',
      items: closed({ name: str, garmentIds: { type: 'array', items: { type: 'string', enum: closetIds } }, reason: str }),
    },
  });
}
