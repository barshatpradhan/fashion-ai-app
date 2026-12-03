import 'server-only';
/**
 * Completing a cut-off garment (owner, 2026-12-03): a cut-out that lost part of the garment (cut off by the photo's
 * edge, or hidden by arms, hands or a top) looks broken in the closet and on the WOS figure. The image model redraws
 * the same garment whole, flat and front-on, once; SAM 3 cuts the drawing out. The scan and the result page keep the
 * real photo; this drawing is only for the closet and the figure. Null on any failure (the real cut-out stays).
 */
import sharp from 'sharp';
import { closetPrompt } from '@/lib/ai/garmentSegment';

export const COMPLETE_PROMPT =
  'Show the exact same garment as in this picture, complete and whole, laid flat and seen from the front. Fill in any ' +
  'part that is cut off or hidden, following the visible cloth. Keep the same colours, fabric, texture, print and ' +
  'details; add nothing new. Plain white background, no people, no hands, no hangers, no text.';

const CANVAS = 1024;
/** The image edit and the SAM cut together; stays inside the closet route's 60 s with the add around it. */
export const COMPLETE_TIMEOUT_MS = 45_000;

export type GarmentCompleteDeps = {
  /** The image model: redraw the square as the prompt asks. */
  draw: (squarePng: Uint8Array, prompt: string) => Promise<Uint8Array>;
  /** SAM 3: the named thing cut out of a JPEG as a cropped transparent PNG, or null. */
  cut: (jpeg: Uint8Array, prompt: string) => Promise<Uint8Array | null>;
  timeoutMs?: number;
};

async function redraw(cutout: Uint8Array, name: string, deps: GarmentCompleteDeps): Promise<Uint8Array | null> {
  const fit = Math.round(CANVAS * 0.8);
  const piece = await sharp(Buffer.from(cutout)).resize(fit, fit, { fit: 'inside' }).png().toBuffer();
  const square = await sharp({ create: { width: CANVAS, height: CANVAS, channels: 3, background: '#ffffff' } })
    .composite([{ input: piece, gravity: 'center' }]).png().toBuffer();
  const drawn = await deps.draw(new Uint8Array(square), COMPLETE_PROMPT);
  const jpeg = await sharp(Buffer.from(drawn)).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();
  return deps.cut(new Uint8Array(jpeg), closetPrompt([], name));
}

export async function completeGarment(cutout: Uint8Array, name: string, deps: GarmentCompleteDeps): Promise<Uint8Array | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deps.timeoutMs ?? COMPLETE_TIMEOUT_MS); });
  try {
    return await Promise.race([redraw(cutout, name, deps), late]);
  } catch (err) {
    console.warn('garment completion failed', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The real one: OpenAI image edit to draw, SAM 3 to cut out. Undefined when either key is missing. */
export async function defaultGarmentComplete(): Promise<((cutout: Uint8Array, name: string) => Promise<Uint8Array | null>) | undefined> {
  const fal = (process.env.FAL_KEY ?? '').trim();
  const openaiKey = (process.env.OPENAI_API_KEY ?? '').trim();
  if (!fal || !openaiKey) return undefined;
  const { default: OpenAI, toFile } = await import('openai');
  const { aiModels } = await import('@/lib/ai/models');
  const { segmentGarment } = await import('@/lib/ai/garmentSegment');
  const client = new OpenAI({ apiKey: openaiKey });
  return (cutout, name) => completeGarment(cutout, name, {
    async draw(square, prompt) {
      const m = aiModels();
      const res = await client.images.edit({
        model: m.openaiImageEdit, image: await toFile(square, 'garment.png', { type: 'image/png' }), prompt,
        size: '1024x1024', quality: m.imageQuality,
      } as Parameters<typeof client.images.edit>[0]);
      const b64 = (res as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json;
      if (!b64) throw new Error('no image');
      return new Uint8Array(Buffer.from(b64, 'base64'));
    },
    cut: (jpeg, prompt) => segmentGarment(jpeg, prompt, { key: fal }),
  });
}
