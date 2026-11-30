import { describe, it, expect, vi, beforeEach } from 'vitest';

const getUser = vi.fn();
vi.mock('@/lib/db/server', () => ({ serverClient: async () => ({ auth: { getUser } }) }));
const runCareLabel = vi.fn();
vi.mock('@/lib/db/careLabel', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/careLabel')>()),
  runCareLabel: (...a: unknown[]) => runCareLabel(...a),
  defaultCareLabelDeps: () => ({}),
}));

import { POST, maxDuration } from '@/app/api/care-label/route';

const req = (body = '{"scanId":"s","image":"x"}') => new Request('http://x/api/care-label', { method: 'POST', body });

describe('POST /api/care-label', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('401 when no user', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST(req())).status).toBe(401);
    expect(runCareLabel).not.toHaveBeenCalled();
  });

  it('403 account_required for a guest, before anything else', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'g', is_anonymous: true } } });
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'account_required' });
    expect(runCareLabel).not.toHaveBeenCalled();
  });

  it('400 on malformed JSON', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u' } } });
    expect((await POST(req('{nope'))).status).toBe(400);
  });

  it('passes the user and body through and returns the result', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u' } } });
    runCareLabel.mockResolvedValue({ status: 422, body: { error: 'not_a_label' } });
    const res = await POST(req());
    expect(runCareLabel).toHaveBeenCalledWith('u', { scanId: 's', image: 'x' }, {});
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'not_a_label' });
  });

  it('500 server_error when something throws', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u' } } });
    runCareLabel.mockRejectedValue(new Error('db down'));
    const res = await POST(req());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'server_error' });
  });

  it('allows up to 60 s (AI call inside)', () => expect(maxDuration).toBe(60));
});
