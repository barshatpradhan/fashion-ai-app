import 'server-only';
/**
 * Shoes facing the front (owner, 2026-12-01): a shoe photo is usually a side view, and no flip turns it to the front.
 * When a shoe is added, the image model draws that exact shoe as a pair seen from the front, once; SAM 3 cuts the
 * pair out so it stands on the WOS figure without a background. The closet keeps the real photo; this drawing is only
 * for the figure. Null on any failure (the figure then shows the photo as a mirrored pair).
 */
import sharp from 'sharp';

export const FRONT_PROMPT =
  'Show this exact shoe as a matching pair seen straight from the front, standing side by side with the toes pointing ' +
  'at the viewer, as if worn by someone facing the camera. Keep the same shoe: its colour, material, sole, laces, ' +
  'straps, logo and details. Plain white background, no feet, no legs, no people, no text.';

const CANVAS = 1024;

export type ShoeFrontDeps = {
  /** The image model: redraw the square as the prompt asks. */
  draw: (squarePng: Uint8Array, prompt: string) => Promise<Uint8Array>;
  /** SAM 3: the named thing cut out of a JPEG as a cropped transparent PNG, or null. */
  cut: (jpeg: Uint8Array, prompt: string) => Promise<Uint8Array | null>;
};

export async function shoeFrontView(cutout: Uint8Array, deps: ShoeFrontDeps): Promise<Uint8Array | null> {
  try {
    const fit = Math.round(CANVAS * 0.8);
    const shoe = await sharp(Buffer.from(cutout)).resize(fit, fit, { fit: 'inside' }).png().toBuffer();
    const square = await sharp({ create: { width: CANVAS, height: CANVAS, channels: 3, background: '#ffffff' } })
      .composite([{ input: shoe, gravity: 'center' }]).png().toBuffer();
    const drawn = await deps.draw(new Uint8Array(square), FRONT_PROMPT);
    const jpeg = await sharp(Buffer.from(drawn)).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();
    return await deps.cut(new Uint8Array(jpeg), 'pair of shoes');
  } catch (err) {
    console.warn('shoe front view failed', err);
    return null;
  }
}

/** The real one: OpenAI image edit to draw, SAM 3 to cut out. Undefined when either key is missing. */
export async function defaultShoeFront(): Promise<((cutout: Uint8Array) => Promise<Uint8Array | null>) | undefined> {
  const fal = (process.env.FAL_KEY ?? '').trim();
  const openaiKey = (process.env.OPENAI_API_KEY ?? '').trim();
  if (!fal || !openaiKey) return undefined;
  const { default: OpenAI, toFile } = await import('openai');
  const { aiModels } = await import('@/lib/ai/models');
  const { segmentGarment } = await import('@/lib/ai/garmentSegment');
  const client = new OpenAI({ apiKey: openaiKey });
  return (cutout) => shoeFrontView(cutout, {
    async draw(square, prompt) {
      const m = aiModels();
      const res = await client.images.edit({
        model: m.openaiImageEdit, image: await toFile(square, 'shoe.png', { type: 'image/png' }), prompt,
        size: '1024x1024', quality: m.imageQuality,
      } as Parameters<typeof client.images.edit>[0]);
      const b64 = (res as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json;
      if (!b64) throw new Error('no image');
      return new Uint8Array(Buffer.from(b64, 'base64'));
    },
    cut: (jpeg, prompt) => segmentGarment(jpeg, prompt, { key: fal }),
  });
}
