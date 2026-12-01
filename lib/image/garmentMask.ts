/**
 * A tapped garment's mask → the two images that are uploaded: a transparent PNG cut-out (closet, result page) and
 * the garment on plain white as a JPEG (what the AI scan reads). The pixel work is pure; only `browserPixelIO`
 * touches the canvas.
 */
import type { Box } from '@/lib/image/crop';
import { JPEG_QUALITY } from '@/lib/image/prepare';

/** One value per photo pixel: 255 = keep, 0 = drop (values between are a soft edge). */
export type Mask = { alpha: Uint8ClampedArray; width: number; height: number };

/** A selection smaller than this share of the photo is refused ("Tap closer to the middle of the garment."). */
export const MIN_SELECTION_SHARE = 0.01;
/** Enclosed gaps smaller than this share of the photo are filled (stray specks inside a garment). */
const HOLE_MAX_SHARE = 0.001;
const ON = 128;

export function selectionShare(m: Mask): number {
  let n = 0;
  for (let i = 0; i < m.alpha.length; i++) if (m.alpha[i] >= ON) n++;
  return m.alpha.length ? n / m.alpha.length : 0;
}

/** The smallest box holding the selection, read from the mask (never from colours: a white shirt is still a shirt). */
export function maskBox(m: Mask): Box | null {
  let minX = m.width, minY = m.height, maxX = -1, maxY = -1;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (m.alpha[y * m.width + x] < ON) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Fill small enclosed gaps, then soften the edge by one pixel (a 3×3 average) so it does not look jagged. */
export function cleanMask(m: Mask): Mask {
  const { width: w, height: h } = m;
  const on = new Uint8Array(w * h);
  for (let i = 0; i < on.length; i++) on[i] = m.alpha[i] >= ON ? 1 : 0;

  // Gaps = empty pixels not connected to the border. Fill each gap smaller than HOLE_MAX_SHARE.
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const flood = (start: number, collect: number[] | null) => {
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      collect?.push(i);
      const x = i % w, y = (i - x) / w;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!seen[j] && !on[j]) { seen[j] = 1; stack.push(j); }
      }
    }
  };
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = y * w + x; if (!on[i] && !seen[i]) flood(i, null); }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = y * w + x; if (!on[i] && !seen[i]) flood(i, null); }
  const maxHole = Math.max(1, Math.floor(w * h * HOLE_MAX_SHARE));
  for (let i = 0; i < on.length; i++) {
    if (on[i] || seen[i]) continue;
    const gap: number[] = [];
    flood(i, gap);
    if (gap.length <= maxHole) for (const j of gap) on[j] = 1;
  }

  const alpha = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          sum += on[ny * w + nx];
          n++;
        }
      }
      alpha[y * w + x] = Math.round((sum / n) * 255);
    }
  }
  return { alpha, width: w, height: h };
}

/** The photo's pixels with the mask applied: transparent cut-out, the same on white, and the box to crop to. */
export function composeGarment(rgba: Uint8ClampedArray, m: Mask): { cutout: Uint8ClampedArray; onWhite: Uint8ClampedArray; box: Box } {
  const cutout = new Uint8ClampedArray(rgba.length);
  const onWhite = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < m.alpha.length; i++) {
    const a = m.alpha[i], k = a / 255, p = i * 4;
    for (let c = 0; c < 3; c++) {
      cutout[p + c] = rgba[p + c];
      onWhite[p + c] = Math.round(rgba[p + c] * k + 255 * (1 - k));
    }
    cutout[p + 3] = a;
    onWhite[p + 3] = 255;
  }
  return { cutout, onWhite, box: maskBox(m) ?? { x: 0, y: 0, width: m.width, height: m.height } };
}

function crop(rgba: Uint8ClampedArray, width: number, box: Box): Uint8ClampedArray {
  const out = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * width + box.x) * 4;
    out.set(rgba.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return out;
}

export type PixelIO = {
  decode(blob: Blob): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }>;
  encodePng(rgba: Uint8ClampedArray, width: number, height: number): Promise<Blob>;
  encodeJpeg(rgba: Uint8ClampedArray, width: number, height: number, quality: number): Promise<Blob>;
  sha256Hex(bytes: ArrayBuffer): Promise<string>;
};

/**
 * Cut the masked garment out of the photo: a PNG cut-out and a white-backed JPEG, both cropped to the garment, and
 * the JPEG's SHA-256 (the scan's imageHash, so the same photo and taps hit the scan cache).
 */
export async function cutGarment(jpeg: Blob, m: Mask, io: PixelIO = browserPixelIO): Promise<{ cutout: Blob; garmentJpeg: Blob; hash: string }> {
  const { rgba, width } = await io.decode(jpeg);
  const { cutout, onWhite, box } = composeGarment(rgba, m);
  const [png, garmentJpeg] = await Promise.all([
    io.encodePng(crop(cutout, width, box), box.width, box.height),
    io.encodeJpeg(crop(onWhite, width, box), box.width, box.height, JPEG_QUALITY),
  ]);
  return { cutout: png, garmentJpeg, hash: await io.sha256Hex(await garmentJpeg.arrayBuffer()) };
}

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

async function encode(rgba: Uint8ClampedArray, width: number, height: number, type: string, quality?: number): Promise<Blob> {
  const c = canvasOf(width, height);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error(`${type} encode failed`))), type, quality));
}

export const browserPixelIO: PixelIO = {
  async decode(blob) {
    const bitmap = await createImageBitmap(blob);
    try {
      const c = canvasOf(bitmap.width, bitmap.height);
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('2D canvas unavailable');
      ctx.drawImage(bitmap, 0, 0);
      return { rgba: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data, width: bitmap.width, height: bitmap.height };
    } finally {
      bitmap.close();
    }
  },
  encodePng: (rgba, w, h) => encode(rgba, w, h, 'image/png'),
  encodeJpeg: (rgba, w, h, q) => encode(rgba, w, h, 'image/jpeg', q),
  async sha256Hex(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  },
};
