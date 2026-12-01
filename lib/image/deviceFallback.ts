/**
 * Run jobs on the first device that works, and keep using it: WebGPU can load the quantized model yet fail when it
 * runs, so a failure at run time also moves on to the next device (wasm). Used by the worker.
 */
export function withDeviceFallback<D extends string>(devices: readonly D[]) {
  let from = 0;
  return async function run<T>(job: (device: D) => Promise<T>): Promise<T> {
    let last: unknown;
    for (let i = from; i < devices.length; i++) {
      try {
        const out = await job(devices[i]);
        from = i;
        return out;
      } catch (err) {
        last = err;
        console.warn(`garment picker: ${devices[i]} failed`, err);
      }
    }
    throw last;
  };
}
