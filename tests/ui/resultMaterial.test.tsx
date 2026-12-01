// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { ResultView, type AnalyzeResponse } from '@/components/ResultView';
import type { KbEntry } from '@/lib/domain/types';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { Material } from '@/lib/domain/material';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/lib/image/prepare', () => ({
  prepareImage: vi.fn(async () => ({ jpeg: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }), width: 1, height: 1, hash: 'h' })),
}));

const vision = (over: Partial<VisionResult> = {}): VisionResult => ({
  is_garment: true, garment_type: 'jacket', category: 'outerwear', parts: {}, pattern: '', colors: [],
  fabric_guess: { value: 'denim', confidence: 0.9, alternatives: [] },
  fibre_guess: { value: 'cotton', confidence: 0.9, alternatives: [] }, fabric_seen_as: '',
  condition_notes: '', visible_techniques: [], tags: [], named_styles: [], ...over,
});
const mat = (over: Partial<Material> = {}): Material =>
  ({ fabric: 'denim', fibre: 'cotton', fibreSource: 'vision', seenAs: null, composition: null, ...over });
const result = (over: Partial<AnalyzeResponse> = {}): AnalyzeResponse => ({
  scanId: 'scan-1', vision: vision(), needsFabricConfirm: false, fabric: 'denim', material: mat(),
  match: { history: [], recipes: [], fabricNotes: [], garmentNote: null, freeRecipeId: null, styleQuestions: [] },
  ...over,
});
const line = () => screen.getByTestId('material-line').textContent;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ResultView: fabric and fibre', () => {
  it('shows "Fabric · Fibre"', () => {
    render(<ResultView result={result()} heroSrc="blob:x" isCutout />);
    expect(line()).toContain('Denim · Cotton');
    expect(screen.queryByText(/to be sure/)).toBeNull();
  });

  it('a low-confidence vision fibre suggests reading the care label', () => {
    render(<ResultView result={result({ vision: vision({ fibre_guess: { value: 'cotton', confidence: 0.4, alternatives: [] } }) })} heroSrc="blob:x" isCutout />);
    expect(screen.getByText('Read the care label to be sure')).toBeTruthy();
  });

  it('a label fibre is marked and its composition listed', () => {
    const composition = [{ fibre: 'cotton', percent: 98, listed: true }, { fibre: 'elastane', percent: 2, listed: true }];
    render(<ResultView result={result({ material: mat({ fibreSource: 'label', composition }) })} heroSrc="blob:x" isCutout />);
    expect(screen.getByText('from the care label')).toBeTruthy();
    expect(screen.getByText('98% cotton, 2% elastane')).toBeTruthy();
  });

  it('an off-list fabric shows the AI name, marked as the AI reading', () => {
    render(<ResultView result={result({ material: mat({ fabric: 'tweed', fibre: 'wool', seenAs: 'bouclé' }) })} heroSrc="blob:x" isCutout />);
    expect(line()).toContain('Bouclé (AI reading) · Wool');
  });

  it('an old response without material shows only the one word', () => {
    render(<ResultView result={result({ material: undefined, fabric: 'denim', vision: vision({ fibre_guess: undefined }) })} heroSrc="blob:x" isCutout />);
    expect(line()).toBe('Denim');
  });

  it('an old response whose one word is a fibre shows it as the fibre', () => {
    render(<ResultView result={result({ material: undefined, fabric: 'cotton', vision: vision({ fibre_guess: undefined, fabric_guess: { value: 'cotton', confidence: 0.9, alternatives: [] } }) })} heroSrc="blob:x" isCutout />);
    expect(line()).toBe('Cotton');
  });
});

describe('ResultView: profiles', () => {
  const SRC = [
    { citation: 'Museum A', url: 'https://museum.example/a', accessed: '2026-11-30' },
    { citation: 'Encyclopedia B', url: 'https://encyclopedia.example/b', accessed: '2026-11-30' },
  ];
  const profile = (fabric: string, over: Partial<KbEntry> = {}): KbEntry => ({
    id: `f-${fabric}`, kind: 'fabric', title: fabric, body: `${fabric} is a cloth.`, tags: [fabric], status: 'reviewed', fabric,
    materialKind: fabric === 'cotton' ? 'fibre' : 'fabric', made: `How ${fabric} is made.`, recognise: `Spot ${fabric}.`, care: `Wash ${fabric}.`, ...over,
  });

  it('shows the fabric profile and the fibre profile with their sections', () => {
    render(<ResultView result={result({ match: { ...result().match, fabricNotes: [profile('denim'), profile('cotton')] } })} heroSrc="blob:x" isCutout />);
    const denim = screen.getByRole('article', { name: 'About denim' });
    expect(within(denim).getByText('How denim is made.')).toBeTruthy();
    expect(within(denim).getByText('Spot denim.')).toBeTruthy();
    expect(within(denim).getByText('Wash denim.')).toBeTruthy();
    expect(screen.getByRole('article', { name: 'About cotton' })).toBeTruthy();
  });

  it('history appears with its sources only when it has two sources from different sites', () => {
    const notes = [profile('denim', { history: 'Woven long ago.', historySources: SRC }), profile('cotton', { history: 'Grown long ago.', historySources: [SRC[0]] })];
    render(<ResultView result={result({ match: { ...result().match, fabricNotes: notes } })} heroSrc="blob:x" isCutout />);
    const denim = screen.getByRole('article', { name: 'About denim' });
    expect(within(denim).getByText('Woven long ago.')).toBeTruthy();
    expect(within(denim).getByRole('link', { name: 'Museum A' }).getAttribute('href')).toBe('https://museum.example/a');
    expect(screen.queryByText('Grown long ago.')).toBeNull();
  });

  it('an off-list fabric shows the closest listed profile but never its history', () => {
    const notes = [profile('tweed', { history: 'Woven long ago.', historySources: SRC })];
    render(<ResultView result={result({ material: mat({ fabric: 'tweed', fibre: null, seenAs: 'bouclé' }), match: { ...result().match, fabricNotes: notes } })} heroSrc="blob:x" isCutout />);
    expect(screen.getByRole('article', { name: 'About tweed' })).toBeTruthy();
    expect(screen.queryByText('Woven long ago.')).toBeNull();
  });

  it('a label with no listed fibre does not still say "to be sure"', () => {
    const composition = [{ fibre: 'ramie', percent: 100, listed: false }];
    render(<ResultView result={result({ vision: vision({ fibre_guess: { value: 'cotton', confidence: 0.4, alternatives: [] } }), material: mat({ composition }) })} heroSrc="blob:x" isCutout />);
    expect(screen.getByText('100% ramie')).toBeTruthy();
    expect(screen.queryByText(/to be sure/)).toBeNull();
  });

  it('a profile without history has no history section', () => {
    render(<ResultView result={result({ match: { ...result().match, fabricNotes: [profile('denim')] } })} heroSrc="blob:x" isCutout />);
    expect(within(screen.getByRole('article', { name: 'About denim' })).queryByText('History')).toBeNull();
  });
});

describe('ResultView: reading the care label', () => {
  const pick = () => fireEvent.change(screen.getByLabelText('Care label photo'), {
    target: { files: [new File([new Uint8Array([1])], 'label.jpg', { type: 'image/jpeg' })] },
  });

  it('posts the label photo and updates the fibre in place', async () => {
    const composition = [{ fibre: 'linen', percent: 100, listed: true }];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      material: mat({ fibre: 'linen', fibreSource: 'label', composition }), match: result().match,
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ResultView result={result()} heroSrc="blob:x" isCutout />);
    pick();
    await waitFor(() => expect(screen.getByText('from the care label')).toBeTruthy());
    expect(line()).toContain('Denim · Linen');
    const [url, init] = fetchMock.mock.calls.find((c) => (c as unknown as [string, RequestInit?])[1]?.body) as unknown as [string, RequestInit];
    expect(url).toBe('/api/care-label');
    expect(JSON.parse(init.body as string)).toEqual({ scanId: 'scan-1', image: '/9j/' });
  });

  it.each([
    ['not_a_label', /doesn't look like a care label/i],
    ['daily_cap', /today's scan limit/i],
    ['ai_busy', /busy right now/i],
  ])('%s shows its message and keeps the fibre', async (code, copy) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: code }), { status: 422 })));
    render(<ResultView result={result()} heroSrc="blob:x" isCutout />);
    pick();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(copy));
    expect(line()).toContain('Denim · Cotton');
  });
});
