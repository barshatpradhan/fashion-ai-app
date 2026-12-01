import OpenAI, { toFile } from 'openai';
import { aiModels, type ModelSet, type TextJob } from '@/lib/ai/models';
import { AiBadOutputError, mapSdkError } from '@/lib/ai/errors';
import { conceptPrompt, needsHighFidelity } from '@/lib/ai/conceptPrompt';
import {
  VISION_PROMPT, CARE_PROMPT, guidePrompt, stylePrompt, jsonOrBad, finishVision, finishCareLabel, finishGuide,
} from '@/lib/ai/prompts';
import { OPENAI_VISION_SCHEMA, OPENAI_CARE_SCHEMA, OPENAI_GUIDE_SCHEMA, openaiLooksSchema, fromOpenAiVision } from '@/lib/ai/schemas';
import { requireAiKey } from '@/lib/env';
import type { AiProvider } from '@/lib/ai/providers/types';

/** The two SDK surfaces we use; tests pass a fake. */
export type OpenAiLike = Pick<OpenAI, 'responses' | 'images'>;

const SIZE = '1024x1024';
// Quality is pinned per profile (models.ts): "auto" may choose high, which can exceed the render timeout.

/** input_fidelity exists only on gpt-image-1 / 1.5; gpt-image-2 and newer reject it. */
export const takesInputFidelity = (model: string) => model === 'gpt-image-1' || model.startsWith('gpt-image-1.5');
/** A request the provider refused as invalid (bad input), as opposed to busy, rate-limited or timed out. */
const isInvalidRequest = (err: unknown) => (err as { status?: unknown } | null)?.status === 400;

const b64Bytes = (b64: string | undefined | null) => {
  if (!b64) throw new AiBadOutputError('OpenAI returned no image');
  return new Uint8Array(Buffer.from(b64, 'base64'));
};

type Content =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string; detail: 'auto' | 'high' | 'low' };
type Answer = { status?: string; output_text?: string; output?: { type?: string; content?: { type?: string }[] }[] };

export function createOpenAiProvider(deps: { client: () => OpenAiLike; models: () => ModelSet }): AiProvider {
  /** One structured-output call: strict JSON schema, the job's reasoning effort, mapped errors. */
  async function json(job: TextJob, model: string, content: Content[], name: string, schema: object): Promise<unknown> {
    const m = deps.models();
    let res: Answer;
    try {
      res = (await deps.client().responses.create({
        model,
        reasoning: { effort: m.openaiEffort[job] },
        input: [{ role: 'user', content }],
        text: { format: { type: 'json_schema', name, schema: schema as Record<string, unknown>, strict: true } },
      } as unknown as Parameters<OpenAI['responses']['create']>[0])) as Answer;
    } catch (err) {
      throw mapSdkError(err);
    }
    if (res.output?.some((o) => o.content?.some((c) => c.type === 'refusal'))) {
      throw new AiBadOutputError(`${name}: the model refused`);
    }
    if (res.status && res.status !== 'completed') throw new AiBadOutputError(`${name}: answer ${res.status}`);
    return jsonOrBad(res.output_text, name);
  }

  // The bytes we already hold, as data: never a public URL for a user's photo.
  const photo = (jpeg: Uint8Array, detail: 'auto' | 'high' = 'auto'): Content =>
    ({ type: 'input_image', image_url: `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`, detail });
  const text = (t: string): Content => ({ type: 'input_text', text: t });

  const fromText: AiProvider['conceptImageFromText'] = async (v, recipe) => {
    const m = deps.models();
    try {
      const res = await deps.client().images.generate({
        model: m.openaiImageText, prompt: conceptPrompt(v, recipe, { withPhoto: false }), size: SIZE, quality: m.imageQuality,
      } as Parameters<OpenAI['images']['generate']>[0]);
      return b64Bytes((res as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json);
    } catch (err) {
      throw mapSdkError(err);
    }
  };

  return {
    name: 'openai',
    async analyzeImage(jpeg) {
      const raw = await json('vision', deps.models().openaiVision, [photo(jpeg), text(VISION_PROMPT)], 'garment_reading', OPENAI_VISION_SCHEMA);
      return finishVision(fromOpenAiVision(raw));
    },
    async readCareLabel(jpeg) {
      // High detail: small printed text.
      const raw = await json('label', deps.models().openaiLabel, [photo(jpeg, 'high'), text(CARE_PROMPT)], 'care_label', OPENAI_CARE_SCHEMA);
      return finishCareLabel(raw);
    },
    async writeGuide(v, recipe, history, garment = null) {
      const raw = await json('guide', deps.models().openaiGuide, [text(guidePrompt(v, recipe, history, garment))], 'redesign_guide', OPENAI_GUIDE_SCHEMA);
      return finishGuide(raw, history);
    },
    async styleLooks(closet, profile, occasion) {
      return json('stylist', deps.models().openaiStylist, [text(stylePrompt(closet, profile, occasion))], 'looks',
        openaiLooksSchema(closet.map((g) => g.id)));
    },
    async conceptImage(v, recipe, jpeg) {
      const m = deps.models();
      try {
        const res = await deps.client().images.edit({
          model: m.openaiImageEdit,
          image: await toFile(jpeg, 'garment.jpg', { type: 'image/jpeg' }),
          prompt: conceptPrompt(v, recipe, { withPhoto: true }),
          size: SIZE,
          quality: m.imageQuality,
          // Keeps the garment's own lettering, logos and pattern; costs more, so only when there is some.
          ...(takesInputFidelity(m.openaiImageEdit) ? { input_fidelity: needsHighFidelity(v) ? 'high' : 'low' } : {}),
        } as Parameters<OpenAI['images']['edit']>[0]);
        return b64Bytes((res as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json);
      } catch (err) {
        // A photo the edit endpoint rejects still gets a Concept, drawn from the same description (one extra
        // call, only on that failure). Busy, rate-limited or timed-out providers are not retried here.
        if (isInvalidRequest(err)) {
          console.warn('concept edit refused the photo; drawing from the description instead');
          return fromText(v, recipe);
        }
        throw mapSdkError(err);
      }
    },
    conceptImageFromText: fromText,
    // Masked editing (owner, 2026-12-01): only where the mask is transparent; the caller puts the rest back exactly.
    async conceptImageMasked(v, recipe, squarePng, maskPng, area) {
      const m = deps.models();
      try {
        const res = await deps.client().images.edit({
          model: m.openaiImageEdit,
          image: await toFile(squarePng, 'garment.png', { type: 'image/png' }),
          mask: await toFile(maskPng, 'mask.png', { type: 'image/png' }),
          prompt: conceptPrompt(v, recipe, { withPhoto: true, masked: area }),
          size: SIZE,
          quality: m.imageQuality,
        } as Parameters<OpenAI['images']['edit']>[0]);
        return b64Bytes((res as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json);
      } catch (err) {
        throw mapSdkError(err);
      }
    },
  };
}

let client: OpenAI | null = null;
/** The real provider: the SDK client is made on first use, with the key the prod profile requires. */
export const openaiProvider: AiProvider = createOpenAiProvider({
  client: () => (client ??= new OpenAI({ apiKey: requireAiKey('OPENAI_API_KEY') })),
  models: aiModels,
});
