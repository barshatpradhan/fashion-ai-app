import 'server-only';
/**
 * Completing a cut-off garment (owner, 2026-12-03): a cut-out that lost part of the garment (cut off by the photo's
 * edge, or hidden by arms, hands or a top) looks broken in the closet and on the WOS figure. The image model redraws
 * the same garment whole, flat and front-on, once; SAM 3 cuts the drawing out. The scan and the result page keep the
 * real photo; this drawing is only for the closet and the figure. Null on any failure (the real cut-out stays).
 */
import sharp from 'sharp';
import { closetPrompt, tidy } from '@/lib/ai/garmentSegment';

export const COMPLETE_PROMPT =
  'Show the exact same garment as in this picture, complete and whole, laid flat and seen from the front. Fill in any ' +
  'part that is cut off or hidden, following the visible cloth. Keep the same colours, fabric, texture, print and ' +
  'details; add nothing new. Plain white background, no people, no hands, no hangers, no text.';

const CANVAS = 1024;
/** A pixel this light in every channel counts as the drawing's plain white background. */
const WHITE = 240;
/** Less of the picture than this left once the white is removed means the garment went with it (a white piece). */
const MIN_KEPT_SHARE = 0.02;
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
  // SAM can be slow or unsure (live, 2026-12-03: it timed out on a denim jacket). The drawing is already paid for and
  // sits on plain white, so its background is removed here instead of throwing it away.
  return (await deps.cut(new Uint8Array(jpeg), closetPrompt([], name))) ?? removeWhiteBackground(drawn);
}

/**
 * The drawing's plain white background made transparent: near-white pixels reached from the picture's edge, so white
 * inside the garment (a collar, a print) stays. Null when almost nothing is left (a white garment on white).
 */
export async function removeWhiteBackground(png: Uint8Array): Promise<Uint8Array | null> {
  const { data, info } = await sharp(Buffer.from(png)).flatten({ background: '#ffffff' }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const isWhite = (i: number) => data[i * 4] >= WHITE && data[i * 4 + 1] >= WHITE && data[i * 4 + 2] >= WHITE;
  const gone = new Uint8Array(w * h);
  const stack: number[] = [];
  const visit = (i: number) => { if (!gone[i] && isWhite(i)) { gone[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < (h - 1) * w) visit(i + w);
  }
  let kept = 0;
  for (let i = 0; i < gone.length; i++) {
    if (gone[i]) data[i * 4 + 3] = 0;
    else kept++;
  }
  if (kept < gone.length * MIN_KEPT_SHARE) return null;
  return tidy(await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer());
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
