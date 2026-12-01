import { describe, it, expect, vi } from 'vitest';
import { falCutout, runCutout, FAL_CUTOUT_URL, MAX_CUTOUT_BYTES, CUTOUT_ERRORS } from '@/lib/ai/cutout';

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 9, 9]);
const dataUri = (bytes: Uint8Array, type: string) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('falCutout', () => {
  it('sends the photo to BiRefNet as a data URI with the key, and returns the PNG bytes', async () => {
    const fetch = vi.fn(async () => ok({ image: { url: dataUri(PNG, 'image/png'), content_type: 'image/png' } }));
    const out = await falCutout(JPEG, { key: 'k-1', fetch });
    expect(out && [...out]).toEqual([...PNG]);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(FAL_CUTOUT_URL);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Key k-1');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      image_url: dataUri(JPEG, 'image/jpeg'), model: 'General Use (Light)', operating_resolution: '1024x1024',
      output_format: 'png', sync_mode: true,
    });
  });

  it('downloads the PNG when fal answers with a link instead of a data URI', async () => {
    const fetch = vi.fn(async (url: string) =>
      url === FAL_CUTOUT_URL ? ok({ image: { url: 'https://cdn.fal.test/out.png' } }) : new Response(PNG, { status: 200 }));
    const out = await falCutout(JPEG, { key: 'k', fetch });
    expect(out && [...out]).toEqual([...PNG]);
    expect(fetch).toHaveBeenLastCalledWith('https://cdn.fal.test/out.png', expect.anything());
  });

  it('is null when fal refuses, answers without an image, or the call throws', async () => {
    expect(await falCutout(JPEG, { key: 'k', fetch: async () => new Response('nope', { status: 401 }) })).toBeNull();
    expect(await falCutout(JPEG, { key: 'k', fetch: async () => ok({}) })).toBeNull();
    expect(await falCutout(JPEG, { key: 'k', fetch: async () => { throw new Error('network'); } })).toBeNull();
  });
});

describe('runCutout', () => {
  const account = { id: 'u1', is_anonymous: false };
  const cut = vi.fn(async () => PNG);

  it('returns the cut-out PNG for an account', async () => {
    const r = await runCutout(account, JPEG, { key: 'k', cut });
    expect(r.status).toBe(200);
    expect(r.png && [...r.png]).toEqual([...PNG]);
  });

  it('refuses without a sign-in, and for guests (anyone can mint a guest; each cut-out is paid)', async () => {
    expect((await runCutout(null, JPEG, { key: 'k', cut })).status).toBe(401);
    const guest = await runCutout({ id: 'g', is_anonymous: true }, JPEG, { key: 'k', cut });
    expect(guest).toMatchObject({ status: 403, error: CUTOUT_ERRORS.accountRequired });
  });

  it('refuses an empty body, a body that is not a JPEG, and one over the size limit', async () => {
    expect((await runCutout(account, new Uint8Array(), { key: 'k', cut })).status).toBe(400);
    expect((await runCutout(account, PNG, { key: 'k', cut })).status).toBe(400);
    const big = new Uint8Array(MAX_CUTOUT_BYTES + 1); big.set([0xff, 0xd8, 0xff]);
    expect((await runCutout(account, big, { key: 'k', cut })).status).toBe(413);
  });

  it('is unavailable (503) without a FAL_KEY, and 502 when fal fails', async () => {
    expect((await runCutout(account, JPEG, { key: '', cut })).status).toBe(503);
    expect((await runCutout(account, JPEG, { key: 'k', cut: async () => null })).status).toBe(502);
  });
});
