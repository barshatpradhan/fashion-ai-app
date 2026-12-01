/**
 * Client-side photo preparation: HEIC -> JPEG conversion, downscale to MAX_EDGE on the long side,
 * JPEG re-encode and SHA-256 of the bytes that will be uploaded. Browser APIs (decoder, canvas,
 * heic2any, background removal) sit behind small injectable functions so tests can use fakes.
 */
import { MESSAGES } from '@/lib/ui/messages';
import { cutoutLooksBroken, measureCutout, type Coverage } from '@/lib/image/crop';
import { canRunImageModels } from '@/lib/image/deviceSupport';

export const MAX_EDGE = 1024;
export const JPEG_QUALITY = 0.85;
/** Refuse before decoding: a huge file can stall or crash the tab. Phone photos are well under this. */
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;

export class UnsupportedImageError extends Error {
  constructor(cause?: unknown) {
    super(MESSAGES.unsupportedFormat, { cause });
    this.name = 'UnsupportedImageError';
  }
}

export class TooLargeImageError extends Error {
  constructor() {
    super(MESSAGES.photoTooLarge);
    this.name = 'TooLargeImageError';
  }
}

export type Decoded = { source: CanvasImageSource; width: number; height: number; close?: () => void };

export type ImageIO = {
  decode(blob: Blob): Promise<Decoded>;
  encodeJpeg(image: Decoded, width: number, height: number, quality: number): Promise<Blob>;
  convertHeic(blob: Blob): Promise<Blob>;
  sha256Hex(bytes: ArrayBuffer): Promise<string>;
};

export type PreparedImage = { jpeg: Blob; width: number; height: number; hash: string };

const HEIC_TYPES = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence']);

export function isHeic(file: File): boolean {
  return HEIC_TYPES.has(file.type.toLowerCase()) || /\.(heic|heif)$/i.test(file.name);
}

/** Fit inside MAX_EDGE on the long side; never upscale. */
export function fitWithin(width: number, height: number, max = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

async function browserDecode(blob: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function browserEncodeJpeg(image: Decoded, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  // JPEG has no alpha: flatten transparent PNGs onto white rather than black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image.source, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('JPEG encode failed'))), 'image/jpeg', quality),
  );
}

async function heic2anyConvert(blob: Blob): Promise<Blob> {
  const { default: heic2any } = await import('heic2any');
  const out = await heic2any({ blob, toType: 'image/jpeg', quality: 0.92 });
  return Array.isArray(out) ? out[0] : out;
}

async function subtleSha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const browserImageIO: ImageIO = {
  decode: browserDecode,
  encodeJpeg: browserEncodeJpeg,
  convertHeic: heic2anyConvert,
  sha256Hex: subtleSha256Hex,
};

export async function prepareImage(file: File, overrides: Partial<ImageIO> = {}): Promise<PreparedImage> {
  const io: ImageIO = { ...browserImageIO, ...overrides };
  if (file.size === 0) throw new UnsupportedImageError();
  if (file.size > MAX_INPUT_BYTES) throw new TooLargeImageError();

  let source: Blob = file;
  if (isHeic(file)) {
    try {
      source = await io.convertHeic(file);
    } catch (err) {
      throw new UnsupportedImageError(err);
    }
  }

  let decoded: Decoded;
  try {
    decoded = await io.decode(source);
  } catch (err) {
    throw new UnsupportedImageError(err);
  }
  if (!(decoded.width > 0 && decoded.height > 0)) {
    decoded.close?.();
    throw new UnsupportedImageError();
  }

  const { width, height } = fitWithin(decoded.width, decoded.height);
  let jpeg: Blob;
  try {
    jpeg = await io.encodeJpeg(decoded, width, height, JPEG_QUALITY);
  } finally {
    decoded.close?.();
  }
  const hash = await io.sha256Hex(await readBytes(jpeg));
  return { jpeg, width, height, hash };
}

/**
 * WebGPU in a worker. Without it inference runs on the main thread (the page is not cross-origin isolated,
 * so wasm gets no threads): one measured scan froze the page for 36.9 s and the timeout below could not fire.
 * Where WebGPU is missing the library falls back to wasm on its own.
 */
export const BG_REMOVAL_CONFIG = {
  device: 'gpu',
  proxyToWorker: true,
  output: { format: 'image/png' },
} as const;
type BgConfig = typeof BG_REMOVAL_CONFIG;

type RemoveBg = (image: Blob, config?: BgConfig) => Promise<Blob>;
type Preload = (config?: BgConfig) => Promise<void>;

/** Loaded on demand: the model and WASM runtime are large and only needed on the scan page. */
async function loadImgly(): Promise<RemoveBg> {
  const mod = await import('@imgly/background-removal');
  return mod.removeBackground as unknown as RemoveBg;
}
async function loadImglyPreload(): Promise<Preload> {
  const mod = await import('@imgly/background-removal');
  return mod.preload as unknown as Preload;
}

/**
 * Fetch the runtime and model (~111 MB from the library CDN) before a photo is picked, so that wait
 * is not part of the scan. Never throws: on failure removal simply loads on demand.
 */
export async function preloadBackgroundRemoval(
  load: () => Promise<Preload> = loadImglyPreload, supported: () => boolean = canRunImageModels,
): Promise<void> {
  if (!supported()) return;
  try {
    const preload = await load();
    await preload(BG_REMOVAL_CONFIG);
  } catch (err) {
    console.warn('background removal preload failed; it will load on demand', err);
  }
}

/** Model download + inference can hang on a slow stage network; past this the original photo is used. */
export const BG_REMOVAL_TIMEOUT_MS = 12_000;

/**
 * Cut-out PNG with transparent background, or null on any failure, after `timeoutMs` (loading the
 * model included), when the cut-out lost too much of the garment (a light garment on a light
 * background); the caller then uses the original photo. A device that cannot run the model asks the server.
 */
export async function removeBackground(
  jpeg: Blob, load: () => Promise<RemoveBg> = loadImgly, timeoutMs: number = BG_REMOVAL_TIMEOUT_MS,
  measure: (png: Blob) => Promise<Coverage> = measureCutout, supported: () => boolean = canRunImageModels,
  remote: (jpeg: Blob) => Promise<Blob | null> = serverCutout,
): Promise<Blob | null> {
  // A phone that cannot hold the model (it got iPhone Safari's tab killed) has the server cut it out instead.
  const run: () => Promise<Blob | null> = supported()
    ? async () => { const lib = await load(); return lib(jpeg, BG_REMOVAL_CONFIG); }
    : () => remote(jpeg);
  const out = await removeBackgroundRaw(run, timeoutMs);
  if (!out) return null;
  try {
    const coverage = await measure(out);
    if (cutoutLooksBroken(coverage)) {
      console.warn('background removal lost part of the garment; using the original photo');
      return null;
    }
  } catch {
    // Measuring is a safety check only: never let it block a cut-out.
  }
  return out;
}

/**
 * The server cut-out (/api/cutout, fal.ai BiRefNet) for devices that cannot run the model. Null when it is not
 * available: a guest, no FAL_KEY on the server, or fal failing.
 */
export async function serverCutout(jpeg: Blob): Promise<Blob | null> {
  const res = await fetch('/api/cutout', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpeg });
  if (!res.ok) {
    console.warn(`server cut-out unavailable (${res.status}); using the original photo`);
    return null;
  }
  const png = await res.blob();
  return png.size > 0 ? png : null;
}

async function removeBackgroundRaw(run: () => Promise<Blob | null>, timeoutMs: number): Promise<Blob | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`background removal took over ${timeoutMs} ms; using the original photo`);
      resolve(null);
    }, timeoutMs);
  });
  const work = (async () => {
    const out = await run();
    return out && out.size > 0 ? out : null;
  })();
  try {
    return await Promise.race([work, timeout]);
  } catch (err) {
    console.warn('background removal failed; using the original photo', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
