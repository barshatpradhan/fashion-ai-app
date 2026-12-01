/// <reference lib="webworker" />
/**
 * Segment Anything in a worker (see lib/image/samModel.ts). Messages: { id, type: 'ready' | 'embed' | 'mask', … };
 * replies: { id, ok, result | error }. Quantized weights only, pinned to one commit (docs/models.md).
 */
import { AutoProcessor, RawImage, SamModel, Tensor, env } from '@huggingface/transformers';
import { withDeviceFallback } from '@/lib/image/deviceFallback';
import { SAM_MODEL as MODEL, SAM_REVISION as REVISION, dtypeFor, type SamDevice as Device } from '@/lib/image/samConfig';


env.allowLocalModels = false;

type Loaded = { model: SamModel; processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>> };
const loaded = new Map<Device, Promise<Loaded>>();

function load(device: Device): Promise<Loaded> {
  let p = loaded.get(device);
  if (!p) {
    p = Promise.all([
      SamModel.from_pretrained(MODEL, { revision: REVISION, dtype: dtypeFor(device), device }) as Promise<SamModel>,
      AutoProcessor.from_pretrained(MODEL, { revision: REVISION }),
    ]).then(([model, processor]) => ({ model, processor }));
    p.catch(() => loaded.delete(device));
    loaded.set(device, p);
  }
  return p;
}

/**
 * WebGPU where the phone has it, else single-thread wasm (the page is not cross-origin isolated). WebGPU can load
 * the quantized model yet fail when it runs, so a failure while reading the photo also moves on to wasm.
 */
const onDevice = withDeviceFallback<Device>('gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm']);
let device: Device | null = null;

// Only the latest photo is kept: its embeddings and the sizes the processor used.
let current: {
  id: number;
  embeddings: Record<string, Tensor>;
  originalSizes: [number, number][];
  reshapedSizes: [number, number][];
} | null = null;
let nextId = 0;

async function embed(jpeg: Blob): Promise<number> {
  const image = await RawImage.fromBlob(jpeg);
  return onDevice(async (d) => {
    const { model, processor } = await load(d);
    const inputs = await processor(image);
    const embeddings = await (model as unknown as { get_image_embeddings(i: unknown): Promise<Record<string, Tensor>> })
      .get_image_embeddings(inputs);
    device = d;
    console.info(`garment picker worker: photo read on ${d}`);
    current = { id: ++nextId, embeddings, originalSizes: inputs.original_sizes, reshapedSizes: inputs.reshaped_input_sizes };
    return current.id;
  });
}

async function mask(photoId: number, points: { x: number; y: number }[]) {
  if (!current || current.id !== photoId || !device) throw new Error('photo no longer loaded');
  const { model, processor } = await load(device);
  const [oh, ow] = current.originalSizes[0];
  const [rh, rw] = current.reshapedSizes[0];
  // Taps are in photo pixels; the model wants them in its resized input's pixels.
  const flat = points.flatMap((p) => [p.x * (rw / ow), p.y * (rh / oh)]);
  const input_points = new Tensor('float32', Float32Array.from(flat), [1, 1, points.length, 2]);
  const input_labels = new Tensor('int64', BigInt64Array.from(points.map(() => BigInt(1))), [1, 1, points.length]);
  const outputs = await (model as unknown as (i: unknown) => Promise<{ pred_masks: Tensor; iou_scores: Tensor }>)(
    { ...current.embeddings, input_points, input_labels },
  );
  const masks = await (processor as unknown as {
    post_process_masks(m: Tensor, o: [number, number][], r: [number, number][]): Promise<Tensor[]>;
  }).post_process_masks(outputs.pred_masks, current.originalSizes, current.reshapedSizes);
  // All candidates (usually a part, the garment, the whole figure), smallest first: the person picks with
  // Smaller / Bigger. The most confident one is often the whole figure, which is not what a tap on a jacket means.
  const [, n, h, w] = masks[0].dims as number[];
  const data = masks[0].data as Uint8Array;
  const out: { alpha: Uint8ClampedArray; width: number; height: number; area: number }[] = [];
  for (let k = 0; k < n; k++) {
    const alpha = new Uint8ClampedArray(w * h);
    let area = 0;
    const offset = k * w * h;
    for (let i = 0; i < alpha.length; i++) if (data[offset + i]) { alpha[i] = 255; area++; }
    out.push({ alpha, width: w, height: h, area });
  }
  return out.sort((x, y) => x.area - y.area).map(({ alpha, width, height }) => ({ alpha, width, height }));
}

/**
 * "Ready" means the photo can be read straight away: the model is loaded AND has run once. The first run on WebGPU
 * compiles its shaders (about 47 s in the 2026-12-01 check, then about 11 s per photo), so it happens here, in the
 * 90 s "Getting ready…" budget, while the person is still choosing a photo, not in the 20 s for reading one.
 */
let warm: Promise<void> | null = null;
function warmUp(): Promise<void> {
  warm ??= onDevice(async (d) => {
    const { model, processor } = await load(d);
    const blank = new RawImage(new Uint8ClampedArray(64 * 64 * 3).fill(255), 64, 64, 3);
    await (model as unknown as { get_image_embeddings(i: unknown): Promise<unknown> }).get_image_embeddings(await processor(blank));
    device = d;
  }).catch((err) => { warm = null; throw err; });
  return warm;
}

self.onmessage = async (e: MessageEvent<{ id: number; type: string; jpeg?: Blob; photoId?: number; points?: { x: number; y: number }[] }>) => {
  const { id, type } = e.data;
  try {
    if (type === 'ready') {
      await warmUp();
      self.postMessage({ id, ok: true });
    } else if (type === 'embed') {
      const photo = await embed(e.data.jpeg!);
      self.postMessage({ id, ok: true, result: photo, device });
    } else if (type === 'mask') {
      const m = await mask(e.data.photoId!, e.data.points!);
      self.postMessage({ id, ok: true, result: m }, m.map((x) => x.alpha.buffer));
    } else {
      throw new Error(`unknown message ${type}`);
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
