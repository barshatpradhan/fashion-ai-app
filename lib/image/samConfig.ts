/** Which Segment Anything files to load (docs/models.md). Shared by the page and the worker; imports nothing. */
export const SAM_MODEL = 'Xenova/sam-vit-base';
export const SAM_REVISION = 'e9ff25bcbb89d0be0758fcdf28e91193bb7eb6e9';

export type SamDevice = 'webgpu' | 'wasm';

/**
 * fp16 on the graphics chip: WebGPU runs it fast, but runs the quantized (int8) files very slowly (over 90 s to read
 * one photo in the 2026-12-01 browser check). Quantized on the processor (wasm), where it is the faster form.
 */
export function dtypeFor(device: SamDevice): 'fp16' | 'q8' {
  return device === 'webgpu' ? 'fp16' : 'q8';
}
