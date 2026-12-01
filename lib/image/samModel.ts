/**
 * Tap-to-cut with Meta's Segment Anything (ViT-B, Apache 2.0; see docs/models.md). The model runs in a Web Worker
 * (lib/image/sam.worker.ts): a photo is read once ("embedded", the slow part), then each tap is fast.
 * `GarmentSession` adds the waits the spec asks for: up to 90 s for the first download ("Getting ready…"), up to
 * 20 s to read the photo, and stale results are dropped when a newer photo is opened.
 */
import type { Mask } from '@/lib/image/garmentMask';
import { canRunImageModels } from '@/lib/image/deviceSupport';

export { SAM_MODEL, SAM_REVISION } from '@/lib/image/samConfig';
export const SAM_DOWNLOAD_TIMEOUT_MS = 90_000;
/** Owner, 2026-12-01: allow a longer wait (a warm read took 11-21 s on a desktop graphics chip; phones are slower). */
export const SAM_EMBED_TIMEOUT_MS = 45_000;
/** A tap that has not answered by then is a failure (the picker offers the whole photo), never a frozen screen. */
export const SAM_MASK_TIMEOUT_MS = 10_000;

/** A tap, in the photo's own pixels. */
export type Point = { x: number; y: number };

export type SamBackend = {
  /** Resolves once the model files are downloaded and loaded. */
  ready(): Promise<void>;
  /** Reads the photo; returns an id for later taps. Only the latest photo is kept. */
  embed(jpeg: Blob): Promise<number>;
  /**
   * The model's candidate masks for these "keep" points (usually three: a part, the garment, the whole figure),
   * smallest first, at the photo's size.
   */
  mask(photoId: number, points: Point[]): Promise<Mask[]>;
};

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took over ${ms} ms`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

export class GarmentSession {
  private gen = 0;
  private photoId: number | null = null;
  /** The photo being (or last) read: opening the same photo again reuses it (React mounts the picker twice in dev). */
  private reading: { jpeg: Blob; id: Promise<number> } | null = null;
  private readonly downloadMs: number;
  private readonly embedMs: number;
  private readonly maskMs: number;
  private readonly supported: () => boolean;

  constructor(
    private readonly backend: SamBackend = defaultBackend(),
    opts: { downloadMs?: number; embedMs?: number; maskMs?: number; supported?: () => boolean } = {},
  ) {
    this.downloadMs = opts.downloadMs ?? SAM_DOWNLOAD_TIMEOUT_MS;
    this.embedMs = opts.embedMs ?? SAM_EMBED_TIMEOUT_MS;
    this.maskMs = opts.maskMs ?? SAM_MASK_TIMEOUT_MS;
    this.supported = opts.supported ?? canRunImageModels;
  }

  /** Read a photo. `onWaiting` fires once if the model is still downloading. A newer `open` makes this one stale. */
  async open(jpeg: Blob, onWaiting?: () => void): Promise<'ready' | 'failed'> {
    const gen = ++this.gen;
    this.photoId = null;
    // On a phone that cannot hold the model, loading it would get the tab killed: offer the whole photo instead.
    if (!this.supported()) return 'failed';
    try {
      let loaded = false;
      const ready = this.backend.ready().then(() => { loaded = true; });
      ready.catch(() => {});
      await Promise.race([ready, new Promise((r) => setTimeout(r, 0))]);
      if (!loaded) onWaiting?.();
      await withTimeout(ready, this.downloadMs, 'model download');
      if (this.reading?.jpeg !== jpeg) {
        const started = performance.now();
        const id = this.backend.embed(jpeg);
        id.then(() => console.info(`garment picker: read the photo in ${Math.round(performance.now() - started)} ms`), () => {});
        this.reading = { jpeg, id };
      }
      const id = await withTimeout(this.reading.id, this.embedMs, 'reading the photo');
      if (gen !== this.gen) return 'failed';
      this.photoId = id;
      return 'ready';
    } catch (err) {
      console.warn('garment picker unavailable', err);
      if (gen === this.gen) this.reading = null;
      return 'failed';
    }
  }

  /** The candidate masks for the taps so far (smallest first); null when the photo is not ready, stale, or failed. */
  async select(points: Point[]): Promise<Mask[] | null> {
    const gen = this.gen;
    const id = this.photoId;
    if (id === null || !points.length) return null;
    try {
      const m = await withTimeout(this.backend.mask(id, points), this.maskMs, 'a tap');
      return gen === this.gen ? m : null;
    } catch (err) {
      console.warn('garment picker tap failed', err);
      return null;
    }
  }

  close() {
    this.gen++;
    this.photoId = null;
  }
}

export { withDeviceFallback } from '@/lib/image/deviceFallback';

// ------------------------------------------------------------------ the worker backend

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };

/** One worker per page, created on first use. */
function workerBackend(): SamBackend {
  let worker: Worker | null = null;
  let seq = 0;
  const pending = new Map<number, Pending>();
  let readyPromise: Promise<void> | null = null;

  const call = <T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> => {
    if (!worker) {
      worker = new Worker(new URL('./sam.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string; device?: string }>) => {
        if (e.data.device) console.info(`garment picker: running on ${e.data.device}`);
        if (!e.data.ok && e.data.error) console.warn(`garment picker worker: ${e.data.error}`);
        const p = pending.get(e.data.id);
        if (!p) return;
        pending.delete(e.data.id);
        if (e.data.ok) p.resolve(e.data.result);
        else p.reject(new Error(e.data.error ?? 'worker error'));
      };
      worker.onerror = (e) => {
        for (const p of pending.values()) p.reject(new Error(e.message || 'worker crashed'));
        pending.clear();
        worker?.terminate();
        worker = null;
        readyPromise = null;
      };
    }
    const id = ++seq;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker!.postMessage({ id, ...msg }, transfer);
    });
  };

  return {
    ready() {
      readyPromise ??= call<void>({ type: 'ready' }).catch((err) => { readyPromise = null; throw err; });
      return readyPromise;
    },
    embed: (jpeg) => call<number>({ type: 'embed', jpeg }),
    async mask(photoId, points) {
      const r = await call<{ alpha: Uint8ClampedArray; width: number; height: number }[]>({ type: 'mask', photoId, points });
      return r.map((m) => ({ alpha: m.alpha, width: m.width, height: m.height }));
    },
  };
}

let shared: SamBackend | null = null;
function defaultBackend(): SamBackend {
  shared ??= workerBackend();
  return shared;
}

let persistAsked = false;

/**
 * Start the download in the background while the person is still choosing a photo, on a fast connection only
 * (never with save-data or slower than 4G: then it downloads when a photo is picked), and ask the browser to keep
 * the files. Never throws.
 */
export async function preloadSam(
  backend: SamBackend = defaultBackend(), supported: () => boolean = canRunImageModels,
): Promise<void> {
  if (!supported()) return;
  try {
    const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
    if (nav.connection?.saveData || (nav.connection?.effectiveType && nav.connection.effectiveType !== '4g')) return;
    if (!persistAsked) {
      persistAsked = true;
      void nav.storage?.persist?.().catch(() => false);
    }
    await backend.ready();
  } catch (err) {
    console.warn('garment picker preload failed; it will load when a photo is picked', err);
  }
}
