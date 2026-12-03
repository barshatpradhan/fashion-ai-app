import 'server-only';
/**
 * Cuts the garment itself out of a photo by name (owner, 2026-12-01). Background removal keeps whatever stands in
 * front of the background, so a worn photo kept the person and their face, and the in-browser picker's masks came
 * back blocky. SAM 3 on fal.ai (text prompt, e.g. "burgundy jumpsuit") returns just that garment, transparent around
 * it, at the photo's own resolution (measured ~0.7 s, $0.005 a photo). Stray specks are dropped and the result is
 * cropped to the garment. Null on any failure or a low score: the caller keeps the cut-out it already has.
 */
import sharp from 'sharp';
import { ACCESSORY_TAGS, GARMENT_TYPES } from '@/lib/domain/vocabulary';
import type { VisionResult } from '@/lib/ai/visionSchema';

export const SAM3_URL = 'https://fal.run/fal-ai/sam-3/image';
/** Below this SAM 3 is guessing (measured: 0.81-0.95 on real garments). */
export const MIN_SEGMENT_SCORE = 0.5;
/** Measured 0.6-9 s live; inside the analyze route's 60 s with the vision call (30 s max) before it. */
export const SEGMENT_TIMEOUT_MS = 20_000;
/** A separate part (a sleeve cut off by an arm in front of it) is kept down to this share of the largest part. */
const MIN_PART_SHARE = 0.05;
const ON = 128;
/** Margin kept around the garment when cropping, as a share of its longer side. */
const MARGIN = 0.03;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const lc = (s: string | undefined | null) => (s ?? '').trim().toLowerCase();

/** "burgundy jumpsuit": the scan's main colour and garment type. */
export function garmentPrompt(v: Pick<VisionResult, 'garment_type' | 'colors'>): string {
  const type = lc(v.garment_type).replace(/[-_]+/g, ' ');
  if (!type) return 'garment';
  const colour = lc(v.colors?.[0]?.name);
  return colour ? `${colour} ${type}` : type;
}

/** A closet piece: its garment-type or accessory tag, else the name the user gave it, else "garment". */
export function closetPrompt(tags: string[], name: string | null | undefined): string {
  const type = tags.map(lc).find((t) => (GARMENT_TYPES as readonly string[]).includes(t) || (ACCESSORY_TAGS as readonly string[]).includes(t));
  if (type) return type.replace(/-/g, ' ');
  return lc(name).replace(/[^\p{L}\p{N} '-]/gu, '').slice(0, 60).trim() || 'garment';
}

/** Keep the garment and its sizeable separate parts; drop small specks (8-connected parts by alpha). */
export function keepMainParts(alpha: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const label = new Int32Array(w * h);
  const sizes: number[] = [0];
  const stack: number[] = [];
  for (let start = 0; start < alpha.length; start++) {
    if (alpha[start] < ON || label[start]) continue;
    const id = sizes.length;
    let n = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      n++;
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (alpha[j] >= ON && !label[j]) { label[j] = id; stack.push(j); }
        }
      }
    }
    sizes.push(n);
  }
  const largest = Math.max(0, ...sizes);
  const out = new Uint8ClampedArray(alpha);
  for (let i = 0; i < out.length; i++) {
    const id = label[i];
    // Faint edge pixels (alpha < ON) belong to no part and are left as they are: they are the garment's soft edge.
    if (id && sizes[id] < largest * MIN_PART_SHARE) out[i] = 0;
  }
  return out;
}

/** Drop specks and crop to the garment with a small margin; null when nothing is left. */
export async function tidy(pngBytes: Buffer): Promise<Uint8Array | null> {
  const { data, info } = await sharp(pngBytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const alpha = new Uint8ClampedArray(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  const kept = keepMainParts(alpha, w, h);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let i = 0; i < kept.length; i++) {
    data[i * 4 + 3] = kept[i];
    if (kept[i] < ON) continue;
    const x = i % w, y = (i - x) / w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (maxX < 0) return null;
  const m = Math.round(Math.max(maxX - minX, maxY - minY) * MARGIN);
  const left = Math.max(0, minX - m), top = Math.max(0, minY - m);
  const width = Math.min(w, maxX + 1 + m) - left, height = Math.min(h, maxY + 1 + m) - top;
  const out = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left, top, width, height }).png({ compressionLevel: 9 }).toBuffer();
  return new Uint8Array(out);
}

/** The named garment cut out of the photo as a cropped transparent PNG, or null (the caller keeps what it has). */
export async function segmentGarment(
  jpeg: Uint8Array, prompt: string, deps: { key: string; fetch?: Fetch; timeoutMs?: number },
): Promise<Uint8Array | null> {
  const doFetch = deps.fetch ?? fetch;
  try {
    const res = await doFetch(SAM3_URL, {
      method: 'POST',
      headers: { Authorization: `Key ${deps.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_url: `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`, prompt,
        // apply_mask: the photo's own pixels inside the garment, transparent outside (checked live).
        apply_mask: true, output_format: 'png', sync_mode: true, include_scores: true,
      }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? SEGMENT_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`segment: fal answered ${res.status}`, (await res.text().catch(() => '')).slice(0, 300));
      return null;
    }
    const j = (await res.json()) as { masks?: { url?: string }[]; scores?: number[]; metadata?: { score?: number }[] };
    const url = j.masks?.[0]?.url;
    const score = j.scores?.[0] ?? j.metadata?.[0]?.score ?? 0;
    if (!url || score < MIN_SEGMENT_SCORE) {
      console.warn(`segment: no confident "${prompt}" (score ${score.toFixed(2)})`);
      return null;
    }
    const bytes = url.startsWith('data:')
      ? Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
      : Buffer.from(await (await doFetch(url, { signal: AbortSignal.timeout(deps.timeoutMs ?? SEGMENT_TIMEOUT_MS) })).arrayBuffer());
    return await tidy(bytes);
  } catch (err) {
    console.warn('segment: failed', err);
    return null;
  }
}

/** The segmenter the routes use: SAM 3 with the server's FAL_KEY, or none when it is not set. */
export function falSegmenter(): ((jpeg: Uint8Array, prompt: string) => Promise<Uint8Array | null>) | undefined {
  const key = (process.env.FAL_KEY ?? '').trim();
  return key ? (jpeg, prompt) => segmentGarment(jpeg, prompt, { key }) : undefined;
}

/** Below this a part mask is SAM 3 guessing. */
const MIN_PART_SCORE = 0.4;

/**
 * A named part of the garment ("sleeves of the jacket") as a size x size 0/1 mask aligned to the image, joining every
 * confident mask SAM 3 returns (both sleeves, both cuffs). Null when nothing confident is found or the call fails.
 * For masked Concept editing (lib/ai/maskedConcept.ts).
 */
export async function segmentPartMask(
  png: Uint8Array, prompt: string, size: number, deps: { key: string; fetch?: Fetch; timeoutMs?: number },
): Promise<Uint8Array | null> {
  const doFetch = deps.fetch ?? fetch;
  try {
    const res = await doFetch(SAM3_URL, {
      method: 'POST',
      headers: { Authorization: `Key ${deps.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_url: `data:image/png;base64,${Buffer.from(png).toString('base64')}`, prompt,
        apply_mask: false, output_format: 'png', sync_mode: true, include_scores: true, return_multiple_masks: true, max_masks: 4,
      }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? SEGMENT_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`part mask: fal answered ${res.status}`);
      return null;
    }
    const j = (await res.json()) as { masks?: { url?: string }[]; scores?: number[] };
    const out = new Uint8Array(size * size);
    let any = false;
    for (const [i, m] of (j.masks ?? []).entries()) {
      if (!m.url?.startsWith('data:') || (j.scores?.[i] ?? 0) < MIN_PART_SCORE) continue;
      // One channel: sharp keeps three for a colour PNG, and reading it as one would stretch the mask.
      const raw = await sharp(Buffer.from(m.url.slice(m.url.indexOf(',') + 1), 'base64'))
        .resize(size, size, { fit: 'fill' }).removeAlpha().extractChannel(0).raw().toBuffer();
      for (let p = 0; p < out.length; p++) if (raw[p] > 127) { out[p] = 1; any = true; }
    }
    if (!any) console.warn(`part mask: no confident "${prompt}"`);
    return any ? out : null;
  } catch (err) {
    console.warn('part mask: failed', err);
    return null;
  }
}
