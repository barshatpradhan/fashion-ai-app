import { geminiGenerate, jpegPart } from '@/lib/ai/gemini';
import { aiModels, thinkingOff } from '@/lib/ai/models';
import { AiBadOutputError } from '@/lib/ai/errors';
import { conceptPrompt } from '@/lib/ai/conceptPrompt';
import { VISION_RESPONSE_SCHEMA, type VisionResult } from '@/lib/ai/visionSchema';
import {
  VISION_PROMPT, CARE_PROMPT, guidePrompt, stylePrompt, jsonOrBad, finishVision, finishCareLabel, finishGuide,
} from '@/lib/ai/prompts';
import type { AiProvider } from '@/lib/ai/providers/types';
import type { KbEntry } from '@/lib/domain/types';

/** Text JSON call. No thinking: these calls adapt given entries; measured medians 2-5 s vs 10-15 s with it. */
async function jsonCall(prompt: string, what: string): Promise<unknown> {
  const m = aiModels();
  const res = await geminiGenerate({
    model: m.geminiText,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: { responseMimeType: 'application/json', temperature: 0.4, ...thinkingOff(m.geminiText) },
  });
  return jsonOrBad(res.text, what);
}

async function image(v: VisionResult, recipe: KbEntry, photo: Uint8Array | null): Promise<Uint8Array> {
  const text = { text: conceptPrompt(v, recipe, { withPhoto: Boolean(photo) }) };
  const parts = photo ? [jpegPart(photo), text] : [text];
  const res = await geminiGenerate({
    model: aiModels().geminiImage,
    contents: [{ role: 'user', parts }],
    config: { responseModalities: ['IMAGE'] },
  });
  const data = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data;
  if (!data) throw new AiBadOutputError('Gemini returned no image');
  return new Uint8Array(Buffer.from(data, 'base64'));
}

/** Gemini for every job (AI_PROFILE=dev). */
export const geminiProvider: AiProvider = {
  name: 'gemini',
  async analyzeImage(jpeg) {
    const m = aiModels();
    const res = await geminiGenerate({
      model: m.geminiVision,
      contents: [{ role: 'user', parts: [jpegPart(jpeg), { text: VISION_PROMPT }] }],
      // No thinking where the model accepts it: describing what is visible needs none (20 s -> ~10 s).
      config: { responseMimeType: 'application/json', responseJsonSchema: VISION_RESPONSE_SCHEMA, temperature: 0.2, ...thinkingOff(m.geminiVision) },
    });
    return finishVision(res.text ?? '');
  },
  async readCareLabel(jpeg) {
    const res = await geminiGenerate({
      model: aiModels().geminiVision,
      contents: [{ role: 'user', parts: [jpegPart(jpeg), { text: CARE_PROMPT }] }],
      config: { responseMimeType: 'application/json', temperature: 0 },
    });
    return finishCareLabel(jsonOrBad(res.text, 'Care label'));
  },
  async writeGuide(v, recipe, history, garment = null) {
    return finishGuide(await jsonCall(guidePrompt(v, recipe, history, garment), 'Guide'), history);
  },
  styleLooks: (closet, profile, occasion) => jsonCall(stylePrompt(closet, profile, occasion), 'Looks'),
  conceptImage: (v, recipe, photo) => image(v, recipe, photo),
  conceptImageFromText: (v, recipe) => image(v, recipe, null),
};
