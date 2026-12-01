import { describe, it, expect, vi } from 'vitest';
import { loadRecentScans, removeRecentScan, type RecentScansClient } from '@/lib/ui/recentScans';

type Row = { id: string; image_path: string | null; cutout_path: string | null; image_hash: string | null; vision?: unknown };

function fake(rows: Row[] | null, opts: { selectError?: boolean; signError?: boolean } = {}) {
  const calls: { limit?: number; signed?: string[] } = {};
  const client: RecentScansClient = {
    async recentRows(limit) {
      calls.limit = limit;
      return opts.selectError ? { data: null, error: { message: 'nope' } } : { data: rows, error: null };
    },
    async signUrls(paths) {
      calls.signed = paths;
      if (opts.signError) return { data: null, error: { message: 'nope' } };
      return { data: paths.map((p) => ({ path: p, signedUrl: `https://signed/${p}` })), error: null };
    },
  };
  return { client, calls };
}

const row = (id: string, hash: string | null, cutout: string | null, type = 'denim jacket'): Row => ({
  id, image_path: `u/${id}.jpg`, cutout_path: cutout, image_hash: hash, vision: { output: { garment_type: type } },
});

describe('loadRecentScans', () => {
  it('maps rows to thumbnails, preferring the cut-out, and names them from the vision result', async () => {
    const { client, calls } = fake([row('a', 'h1', 'u/a-cutout.png'), row('b', 'h2', null, 'striped shirt')]);
    const out = await loadRecentScans(client, 6);
    expect(calls.limit).toBeGreaterThanOrEqual(6);
    expect(out).toEqual([
      { id: 'a', name: 'Denim jacket', thumb: 'https://signed/u/a-cutout.png', isCutout: true,
        source: { imagePath: 'u/a.jpg', cutoutPath: 'u/a-cutout.png', imageHash: 'h1' } },
      { id: 'b', name: 'Striped shirt', thumb: 'https://signed/u/b.jpg', isCutout: false,
        source: { imagePath: 'u/b.jpg', cutoutPath: 'u/b.jpg', imageHash: 'h2' } },
    ]);
  });

  it('keeps only the newest scan of the same photo and caps the count', async () => {
    const rows = [row('a', 'h1', null), row('b', 'h1', null), row('c', 'h2', null), row('d', 'h3', null)];
    const out = await loadRecentScans(fake(rows).client, 2);
    expect(out.map((r) => r.id)).toEqual(['a', 'c']);
  });

  it('skips rows without a hash or a readable vision result', async () => {
    const rows = [row('a', null, null), { ...row('b', 'h2', null), vision: null }, row('c', 'h3', null)];
    const out = await loadRecentScans(fake(rows).client, 6);
    expect(out.map((r) => r.id)).toEqual(['c']);
  });

  // Owner, 2026-12-01: scans can be removed from the scan page; a scan whose images were removed is not shown.
  it('skips scans whose images were removed', async () => {
    const { client } = fake([{ ...row('gone', 'h1', null), image_path: null }, row('kept', 'h2', null)]);
    expect((await loadRecentScans(client, 6)).map((r) => r.id)).toEqual(['kept']);
  });

  it('returns nothing (never throws) when the query or signing fails', async () => {
    expect(await loadRecentScans(fake(null, { selectError: true }).client, 6)).toEqual([]);
    expect(await loadRecentScans(fake([row('a', 'h1', null)], { signError: true }).client, 6)).toEqual([]);
  });
});

describe('removeRecentScan', () => {
  it('asks the closet API to delete the scan images and reads its answer', async () => {
    const post = vi.fn(async () => ({ status: 200, json: { deleted: 's1' } }));
    expect(await removeRecentScan('s1', post)).toBe('ok');
    expect(post).toHaveBeenCalledWith({ action: 'delete_scan', scanId: 's1' });
    expect(await removeRecentScan('s1', async () => ({ status: 409, json: { error: 'scan_in_use' } }))).toBe('in_closet');
    expect(await removeRecentScan('s1', async () => ({ status: 500, json: {} }))).toBe('error');
    expect(await removeRecentScan('s1', async () => { throw new Error('offline'); })).toBe('error');
  });
});
