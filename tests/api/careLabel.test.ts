import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runCareLabel, CARE_LABEL_ERRORS, MAX_LABEL_BYTES, type CareLabelDeps, type CareLabelRepo } from '@/lib/db/careLabel';
import { DAILY_SCAN_CAP } from '@/lib/db/scans';
import { AiRateLimitError } from '@/lib/ai/errors';
import type { CareLabel } from '@/lib/domain/careLabel';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';

const U = 'user-1';
const SID = 'scan-1';
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const body = { scanId: SID, image: b64(JPEG) };

const vision = (over: Partial<VisionResult> = {}): VisionResult => ({
  is_garment: true, garment_type: 'shirt', category: 'top', parts: {}, pattern: '', colors: [],
  fabric_guess: { value: 'chambray', confidence: 0.8, alternatives: [] },
  fibre_guess: { value: 'polyester', confidence: 0.3, alternatives: [] }, fabric_seen_as: '',
  condition_notes: '', visible_techniques: [], tags: [], named_styles: [], ...over,
});
const label = (rows: [string, number | null, boolean][], isLabel = true): CareLabel => ({
  isLabel,
  text: rows.map(([f, p]) => `${p ?? ''}% ${f}`).join(' '),
  composition: rows.map(([fibre, percent, listed]) => ({ fibre, percent, listed })),
});
const ENTRIES: KbEntry[] = [
  { id: 'f-cotton', kind: 'fabric', title: 'Cotton', body: '', tags: ['cotton'], status: 'reviewed' },
  { id: 'f-polyester', kind: 'fabric', title: 'Polyester', body: '', tags: ['polyester'], status: 'reviewed' },
];

type Opts = {
  owner?: string; missing?: boolean; count?: number; demo?: boolean; reading?: CareLabel;
  read?: () => Promise<CareLabel>; v?: VisionResult;
  stored?: { fibreFinal: string; fibreSource: 'vision' | 'label' | 'user' };
};

function setup(opts: Opts = {}) {
  const repo: CareLabelRepo = {
    loadScan: vi.fn(async () => opts.missing ? null : ({
      id: SID, userId: opts.owner ?? U, vision: opts.v ?? vision(), fabricFinal: 'chambray',
      fibreFinal: opts.stored?.fibreFinal ?? 'polyester', fibreSource: opts.stored?.fibreSource ?? ('vision' as const), labelComposition: null,
    })),
    listCorrections: vi.fn(async () => []),
    countSince: vi.fn(async () => opts.count ?? 0),
    isDemo: vi.fn(async () => opts.demo ?? false),
    isPremium: vi.fn(async () => false),
    loadReviewedEntries: vi.fn(async () => ENTRIES),
    saveReading: vi.fn(async () => {}),
    setLabelFibre: vi.fn(async () => {}),
    replaceMatches: vi.fn(async () => {}),
    outdateGuides: vi.fn(async () => {}),
  };
  const read = vi.fn(opts.read ?? (async () => opts.reading ?? label([['cotton', 98, true], ['elastane', 2, true]])));
  const deps: CareLabelDeps = {
    repo, read, now: () => new Date('2026-11-30T12:00:00Z'), timeoutMs: 1000,
    guard: (_k, fn) => fn(), model: { provider: 'openai', model: 'label-model' },
  };
  return { repo, read, deps };
}
const unchanged = (s: ReturnType<typeof setup>) => {
  expect(s.repo.setLabelFibre).not.toHaveBeenCalled();
  expect(s.repo.replaceMatches).not.toHaveBeenCalled();
};

describe('runCareLabel', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads the label: the main listed fibre becomes the scan fibre, from the label, with the composition', async () => {
    const s = setup();
    const r = await runCareLabel(U, body, s.deps);
    expect(r.status).toBe(200);
    const reading = label([['cotton', 98, true], ['elastane', 2, true]]);
    expect(s.read).toHaveBeenCalledWith(JPEG);
    expect(s.repo.saveReading).toHaveBeenCalledWith(SID, U, reading, { provider: 'openai', model: 'label-model' });
    expect(s.repo.setLabelFibre).toHaveBeenCalledWith(SID, 'cotton', { composition: reading.composition, text: reading.text });
    const b = r.body as { material: Record<string, unknown>; match: { fabricNotes: KbEntry[] } };
    expect(b.material).toMatchObject({ fabric: 'chambray', fibre: 'cotton', fibreSource: 'label', composition: reading.composition });
    expect(b.match.fabricNotes.map((e) => e.id)).toEqual(['f-cotton']);
    expect(s.repo.replaceMatches).toHaveBeenCalledWith(SID, [expect.objectContaining({ kbEntryId: 'f-cotton' })]);
  });

  it('no listed fibre on the label: the fibre stays, the composition is still kept', async () => {
    const reading = label([['ramie', 100, false]]);
    const s = setup({ reading });
    const r = await runCareLabel(U, body, s.deps);
    expect(r.status).toBe(200);
    expect(s.repo.setLabelFibre).toHaveBeenCalledWith(SID, null, { composition: reading.composition, text: reading.text });
    expect((r.body as { material: Record<string, unknown> }).material)
      .toMatchObject({ fibre: 'polyester', fibreSource: 'vision', composition: reading.composition });
  });

  it('a later label with no listed fibre clears the earlier label fibre (the vision guess shows again)', async () => {
    const reading = label([['ramie', 100, false]]);
    const s = setup({ reading, stored: { fibreFinal: 'cotton', fibreSource: 'label' } });
    const r = await runCareLabel(U, body, s.deps);
    expect(s.repo.setLabelFibre).toHaveBeenCalledWith(SID, null, { composition: reading.composition, text: reading.text });
    expect((r.body as { material: Record<string, unknown> }).material)
      .toMatchObject({ fibre: 'polyester', fibreSource: 'vision', composition: reading.composition });
  });

  it('a photo that is not a label is 422; the reading is kept for the daily cap but the scan is unchanged', async () => {
    const s = setup({ reading: label([], false) });
    expect(await runCareLabel(U, body, s.deps)).toEqual({ status: 422, body: { error: CARE_LABEL_ERRORS.notALabel } });
    expect(s.repo.saveReading).toHaveBeenCalledTimes(1);
    unchanged(s);
  });

  it('a label with nothing readable (empty composition) is 422 too', async () => {
    const s = setup({ reading: label([], true) });
    expect((await runCareLabel(U, body, s.deps)).status).toBe(422);
    unchanged(s);
  });

  it('at the daily cap: 429 and no AI call', async () => {
    const s = setup({ count: DAILY_SCAN_CAP });
    expect(await runCareLabel(U, body, s.deps)).toEqual({ status: 429, body: { error: 'daily_cap' } });
    expect(s.read).not.toHaveBeenCalled();
    expect(s.repo.countSince).toHaveBeenCalledWith(U, new Date('2026-11-30T00:00:00Z'));
  });

  it('the demo account is not capped', async () => {
    const s = setup({ count: DAILY_SCAN_CAP, demo: true });
    expect((await runCareLabel(U, body, s.deps)).status).toBe(200);
  });

  it("another user's scan, or an unknown one, is 404 with no AI call", async () => {
    for (const s of [setup({ owner: 'someone-else' }), setup({ missing: true })]) {
      expect(await runCareLabel(U, body, s.deps)).toEqual({ status: 404, body: { error: 'not_found' } });
      expect(s.read).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['no scanId', { image: body.image }],
    ['no image', { scanId: SID }],
    ['not base64', { scanId: SID, image: '%%%' }],
    ['not a JPEG', { scanId: SID, image: b64(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])) }],
    ['too large', { scanId: SID, image: b64(new Uint8Array(MAX_LABEL_BYTES + 1).fill(0xff)) }],
    ['null', null],
  ])('%s is 400 with no AI call', async (_name, input) => {
    const s = setup();
    expect(await runCareLabel(U, input, s.deps)).toEqual({ status: 400, body: { error: 'bad_request' } });
    expect(s.read).not.toHaveBeenCalled();
  });

  it('the AI busy or timing out is 503 and nothing is written', async () => {
    const s = setup({ read: async () => { throw new AiRateLimitError('busy'); } });
    expect(await runCareLabel(U, body, s.deps)).toEqual({ status: 503, body: { error: 'ai_busy' } });
    expect(s.repo.saveReading).not.toHaveBeenCalled();
    unchanged(s);
  });
});
