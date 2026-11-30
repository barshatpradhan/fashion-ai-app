import { describe, it, expect, vi, beforeEach } from 'vitest';

const getUser = vi.fn();
vi.mock('@/lib/db/server', () => ({ serverClient: async () => ({ auth: { getUser } }) }));
const runAnalyze = vi.fn();
vi.mock('@/lib/db/scans', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/scans')>()),
  runAnalyze: (...a: unknown[]) => runAnalyze(...a),
  defaultAnalyzeDeps: () => ({}),
}));
const runGuide = vi.fn();
const runRender = vi.fn();
vi.mock('@/lib/db/guides', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/guides')>()),
  runGuide: (...a: unknown[]) => runGuide(...a),
  runRender: (...a: unknown[]) => runRender(...a),
  defaultGuideDeps: () => ({}),
}));
const runCorrect = vi.fn();
vi.mock('@/lib/db/corrections', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/corrections')>()),
  runCorrect: (...a: unknown[]) => runCorrect(...a),
  supabaseCorrectionRepo: () => ({}),
}));

import { POST as analyze } from '@/app/api/analyze/route';
import { POST as guide } from '@/app/api/guide/route';
import { POST as render } from '@/app/api/render/route';
import { POST as correct } from '@/app/api/correct/route';
import { isGuest } from '@/lib/db/scans';

const req = () => new Request('http://x/api', { method: 'POST', body: '{"a":1}' });
const guest = { data: { user: { id: 'g', is_anonymous: true } } };
const account = { data: { user: { id: 'u', is_anonymous: false } } };
const full = { status: 200, body: { scanId: 's1', vision: { garment_type: 'shirt' }, match: { recipes: [] }, needsFabricConfirm: false, fabric: 'cotton' } };

describe('scan output is for accounts only', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('a guest is refused before any analysis runs (no AI call, no scan row)', async () => {
    getUser.mockResolvedValue(guest);
    const res = await analyze(req());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'account_required' });
    expect(runAnalyze).not.toHaveBeenCalled();
  });

  it('an account gets the full result', async () => {
    getUser.mockResolvedValue(account);
    runAnalyze.mockResolvedValue(full);
    expect(await (await analyze(req())).json()).toEqual(full.body);
  });

  it.each([['analyze', analyze, runAnalyze], ['guide', guide, runGuide], ['render', render, runRender], ['correct', correct, runCorrect]] as const)(
    '%s refuses a guest with 403 account_required and never runs',
    async (_name, route, service) => {
      getUser.mockResolvedValue(guest);
      const res = await route(req());
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'account_required' });
      expect(service).not.toHaveBeenCalled();
    },
  );

  it('isGuest only for anonymous users', () => {
    expect(isGuest({ is_anonymous: true })).toBe(true);
    expect(isGuest({ is_anonymous: false })).toBe(false);
    expect(isGuest(null)).toBe(false);
  });
});
