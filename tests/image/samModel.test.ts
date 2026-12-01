import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { GarmentSession, preloadSam, SAM_EMBED_TIMEOUT_MS, type SamBackend } from '@/lib/image/samModel';
import { withDeviceFallback } from '@/lib/image/deviceFallback';
import type { Mask } from '@/lib/image/garmentMask';

const MASK: Mask = { alpha: new Uint8ClampedArray([255, 0]), width: 2, height: 1 };
const jpeg = new Blob([new Uint8Array([1])], { type: 'image/jpeg' });
const later = <T>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));

function backend(over: Partial<SamBackend> = {}): SamBackend {
  let id = 0;
  return {
    ready: vi.fn(async () => {}),
    embed: vi.fn(async () => ++id),
    mask: vi.fn(async () => [MASK]),
    ...over,
  };
}
const fast = { downloadMs: 50, embedMs: 50 };

afterEach(() => vi.unstubAllGlobals());

describe('GarmentSession', () => {
  it('ready at once: opens without "getting ready", and a tap returns the mask', async () => {
    const b = backend();
    const s = new GarmentSession(b, fast);
    const waiting = vi.fn();
    expect(await s.open(jpeg, waiting)).toBe('ready');
    expect(waiting).not.toHaveBeenCalled();
    expect(await s.select([{ x: 1, y: 0 }])).toEqual([MASK]);
    expect(b.mask).toHaveBeenCalledWith(1, [{ x: 1, y: 0 }]);
  });

  it('a slow download shows "getting ready" once, then opens', async () => {
    const s = new GarmentSession(backend({ ready: () => later(20, undefined) }), fast);
    const waiting = vi.fn();
    expect(await s.open(jpeg, waiting)).toBe('ready');
    expect(waiting).toHaveBeenCalledTimes(1);
  });

  it('a download over the limit fails', async () => {
    const s = new GarmentSession(backend({ ready: () => later(200, undefined) }), fast);
    expect(await s.open(jpeg)).toBe('failed');
    expect(await s.select([{ x: 0, y: 0 }])).toBeNull();
  });

  it('a failed download fails', async () => {
    const s = new GarmentSession(backend({ ready: async () => { throw new Error('network'); } }), fast);
    expect(await s.open(jpeg)).toBe('failed');
  });

  it('reading the photo over the limit, or throwing, fails', async () => {
    expect(await new GarmentSession(backend({ embed: () => later(200, 1) }), fast).open(jpeg)).toBe('failed');
    expect(await new GarmentSession(backend({ embed: async () => { throw new Error('oom'); } }), fast).open(jpeg)).toBe('failed');
  });

  it('a tap that crashes the model returns null (the picker shows the failure screen)', async () => {
    const s = new GarmentSession(backend({ mask: async () => { throw new Error('worker died'); } }), fast);
    await s.open(jpeg);
    expect(await s.select([{ x: 0, y: 0 }])).toBeNull();
  });

  it('a tap that never answers gives up after the tap limit (no frozen screen)', async () => {
    const s = new GarmentSession(backend({ mask: () => new Promise<Mask[]>(() => {}) }), { ...fast, maskMs: 30 });
    await s.open(jpeg);
    expect(await s.select([{ x: 0, y: 0 }])).toBeNull();
  });

  it('opening the same photo again (the picker mounted twice) reads it only once', async () => {
    const b = backend({ embed: vi.fn(() => later(20, 7)) });
    const s = new GarmentSession(b, fast);
    const first = s.open(jpeg);
    s.close();
    expect(await s.open(jpeg)).toBe('ready');
    await first;
    expect(b.embed).toHaveBeenCalledTimes(1);
    expect(await s.select([{ x: 0, y: 0 }])).toEqual([MASK]);
  });

  it('a second photo while the first is still being read: the first never yields a mask, the second does', async () => {
    let id = 0;
    const b = backend({ embed: (j: Blob) => later(j === jpeg ? 30 : 5, ++id) });
    const s = new GarmentSession(b, fast);
    const first = s.open(jpeg);
    const second = s.open(new Blob([new Uint8Array([2])], { type: 'image/jpeg' }));
    expect(await s.select([{ x: 0, y: 0 }])).toBeNull();
    expect(await second).toBe('ready');
    await first;
    await s.select([{ x: 0, y: 0 }]);
    expect(b.mask).toHaveBeenLastCalledWith(2, [{ x: 0, y: 0 }]);
  });
});

describe('preloadSam', () => {
  const stubNav = (connection: object | undefined, persist = vi.fn(async () => true)) => {
    vi.stubGlobal('navigator', { connection, storage: { persist } });
    return persist;
  };

  it('downloads on a fast connection and asks to keep the files', async () => {
    const persist = stubNav({ effectiveType: '4g', saveData: false });
    const b = backend();
    await preloadSam(b);
    expect(b.ready).toHaveBeenCalled();
    expect(persist).toHaveBeenCalled();
  });

  it.each([[{ effectiveType: '4g', saveData: true }], [{ effectiveType: '3g', saveData: false }]])('skips on %o', async (conn) => {
    stubNav(conn);
    const b = backend();
    await preloadSam(b);
    expect(b.ready).not.toHaveBeenCalled();
  });

  it('never throws when the download fails', async () => {
    stubNav({ effectiveType: '4g' });
    await expect(preloadSam(backend({ ready: async () => { throw new Error('x'); } }))).resolves.toBeUndefined();
  });
});

describe('withDeviceFallback', () => {
  it('uses the first device that works and remembers it', async () => {
    const tried: string[] = [];
    const run = withDeviceFallback(['webgpu', 'wasm'] as const);
    const job = async (d: string) => { tried.push(d); if (d === 'webgpu') throw new Error('int8 op unsupported'); return d; };
    expect(await run(job)).toBe('wasm');
    expect(await run(job)).toBe('wasm');
    expect(tried).toEqual(['webgpu', 'wasm', 'wasm']);
  });

  it('rethrows when every device fails', async () => {
    const run = withDeviceFallback(['webgpu', 'wasm'] as const);
    await expect(run(async () => { throw new Error('no'); })).rejects.toThrow('no');
  });
});

describe('worker bundling', () => {
  // The worker must not import the module that creates it: the circular import bundles them together and the
  // worker never starts (seen in the browser check, 2026-12-01).
  it('sam.worker.ts does not import samModel.ts', () => {
    expect(readFileSync('lib/image/sam.worker.ts', 'utf8')).not.toMatch(/from '@\/lib\/image\/samModel'/);
  });
});

describe('model weights per device', () => {
  it('fp16 on the graphics chip (WebGPU runs it fast), quantized on the processor (wasm)', async () => {
    const { dtypeFor } = await import('@/lib/image/samConfig');
    expect(dtypeFor('webgpu')).toBe('fp16');
    expect(dtypeFor('wasm')).toBe('q8');
  });
});

describe('time limits', () => {
  it('reading a photo may take up to 45 s (owner, 2026-12-01: allow a longer wait)', () => {
    expect(SAM_EMBED_TIMEOUT_MS).toBe(45_000);
  });
});

// Regression: on iPhone the picker loaded Segment Anything right after "Use Photo" and Safari killed the tab
// ("A problem repeatedly occurred on .../scan"). Devices that cannot run the models skip it: the picker shows its
// failure note and offers the whole photo.
describe('devices that cannot run the model', () => {
  it('open fails at once without loading the model', async () => {
    const b = backend();
    const s = new GarmentSession(b, { ...fast, supported: () => false });
    expect(await s.open(jpeg)).toBe('failed');
    expect(b.ready).not.toHaveBeenCalled();
    expect(b.embed).not.toHaveBeenCalled();
  });

  it('preloadSam downloads nothing', async () => {
    vi.stubGlobal('navigator', { connection: { effectiveType: '4g' }, storage: { persist: vi.fn(async () => true) } });
    const b = backend();
    await preloadSam(b, () => false);
    expect(b.ready).not.toHaveBeenCalled();
  });
});
