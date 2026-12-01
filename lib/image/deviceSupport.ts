/**
 * Whether this device can run the in-browser image models (background removal, ~111 MB; Segment Anything for the
 * garment picker) without the browser killing the tab. On iPhone they ran Safari out of memory ("A problem
 * repeatedly occurred on .../scan" right after "Use Photo"), and every iOS browser is WebKit with the same limit.
 * Devices that report under 4 GB of memory are skipped too. Those keep the whole photo, the same fallback as when a
 * model fails. Imports nothing, so the page, the picker and the worker-facing code can all share it.
 */
export type DeviceInfo = { userAgent?: string; platform?: string; maxTouchPoints?: number; deviceMemory?: number };

export function canRunImageModels(
  nav: DeviceInfo | undefined = typeof navigator === 'undefined' ? undefined : (navigator as unknown as DeviceInfo),
): boolean {
  if (!nav) return false;
  const iOS = /iPhone|iPad|iPod/.test(nav.userAgent ?? '') || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
  if (iOS) return false;
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 4) return false;
  return true;
}
