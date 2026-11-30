import { describe, it, expect, vi, beforeEach } from 'vitest';

const getUser = vi.fn();
vi.mock('@/lib/db/server', () => ({ serverClient: async () => ({ auth: { getUser } }) }));
const loadConcepts = vi.fn();
vi.mock('@/lib/db/concepts', () => ({
  loadConcepts: (...a: unknown[]) => loadConcepts(...a),
  supabaseConceptRepo: () => ({}),
}));

import { GET } from '@/app/api/closet/concepts/route';

describe('GET /api/closet/concepts', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('401 when not signed in, and nothing is loaded', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await GET();
    expect(res.status).toBe(401);
    expect(loadConcepts).not.toHaveBeenCalled();
  });

  it('loads only the signed-in user\'s concepts, uncached', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u-1' } } });
    loadConcepts.mockResolvedValue({ status: 200, body: { concepts: [] } });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(loadConcepts.mock.calls[0][0]).toBe('u-1');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('500 server_error JSON when loading fails', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u-1' } } });
    loadConcepts.mockRejectedValue(new Error('db down'));
    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'server_error' });
  });
});
