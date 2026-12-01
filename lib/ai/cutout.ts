/**
 * Background removal on the server, for phones that cannot run the in-browser model (iPhone Safari ran out of
 * memory; see lib/image/deviceSupport.ts). The photo goes to fal.ai's BiRefNet v2 (MIT model, "General Use
 * (Light)", paid per use) and the transparent PNG comes back. The key stays on the server (FAL_KEY).
 */

export const FAL_CUTOUT_URL = 'https://fal.run/fal-ai/birefnet/v2';
/** The client sends the prepared photo (1024 px long side, ~100-300 KB); anything far larger is not one. */
export const MAX_CUTOUT_BYTES = 4 * 1024 * 1024;
/** Stays under the client's own wait (BG_REMOVAL_TIMEOUT_MS) so a slow call ends here, not as a hung request. */
export const FAL_TIMEOUT_MS = 11_000;

export const CUTOUT_ERRORS = {
  unauthorized: 'unauthorized',
  accountRequired: 'account_required',
  badRequest: 'bad_request',
  tooLarge: 'too_large',
  unavailable: 'cutout_unavailable',
  failed: 'cutout_failed',
} as const;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
/** Bytes backed by a plain ArrayBuffer, so they can be sent as a Response body. */
type Bytes = Uint8Array<ArrayBuffer>;

function fromDataUri(uri: string): Bytes | null {
  const m = /^data:[^;,]*(;base64)?,([\s\S]*)$/.exec(uri);
  if (!m) return null;
  return m[1] ? new Uint8Array(Buffer.from(m[2], 'base64')) : new TextEncoder().encode(decodeURIComponent(m[2]));
}

/** The cut-out PNG, or null on any failure (the caller then keeps the original photo). */
export async function falCutout(
  jpeg: Uint8Array, deps: { key: string; fetch?: Fetch; timeoutMs?: number },
): Promise<Bytes | null> {
  const doFetch = deps.fetch ?? fetch;
  const signal = AbortSignal.timeout(deps.timeoutMs ?? FAL_TIMEOUT_MS);
  try {
    const res = await doFetch(FAL_CUTOUT_URL, {
      method: 'POST',
      headers: { Authorization: `Key ${deps.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_url: `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`,
        model: 'General Use (Light)',
        operating_resolution: '1024x1024',
        output_format: 'png',
        // The PNG comes back inline and is not kept in fal's request history.
        sync_mode: true,
      }),
      signal,
    });
    if (!res.ok) {
      console.warn(`cutout: fal answered ${res.status}`, (await res.text().catch(() => '')).slice(0, 300));
      return null;
    }
    const url = ((await res.json()) as { image?: { url?: unknown } })?.image?.url;
    if (typeof url !== 'string' || !url) return null;
    if (url.startsWith('data:')) return fromDataUri(url);
    const img = await doFetch(url, { signal });
    return img.ok ? new Uint8Array(await img.arrayBuffer()) : null;
  } catch (err) {
    console.warn('cutout: fal call failed', err);
    return null;
  }
}

export type CutoutResult = { status: number; png?: Bytes; error?: string };

/**
 * The /api/cutout rules: accounts only (a guest costs nothing to create, and every cut-out is paid), a JPEG of a
 * sensible size, then fal.
 */
export async function runCutout(
  user: { id: string; is_anonymous?: boolean } | null, body: Uint8Array,
  deps: { key: string; cut?: (jpeg: Uint8Array) => Promise<Bytes | null> },
): Promise<CutoutResult> {
  if (!user) return { status: 401, error: CUTOUT_ERRORS.unauthorized };
  if (user.is_anonymous === true) return { status: 403, error: CUTOUT_ERRORS.accountRequired };
  if (body.length > MAX_CUTOUT_BYTES) return { status: 413, error: CUTOUT_ERRORS.tooLarge };
  if (body.length < 3 || body[0] !== 0xff || body[1] !== 0xd8 || body[2] !== 0xff) {
    return { status: 400, error: CUTOUT_ERRORS.badRequest };
  }
  if (!deps.key) return { status: 503, error: CUTOUT_ERRORS.unavailable };
  const cut = deps.cut ?? ((jpeg) => falCutout(jpeg, { key: deps.key }));
  const png = await cut(body);
  return png && png.length ? { status: 200, png } : { status: 502, error: CUTOUT_ERRORS.failed };
}
