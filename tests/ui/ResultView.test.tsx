// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { ResultView, type AnalyzeResponse } from '@/components/ResultView';
import type { KbEntry } from '@/lib/domain/types';
import type { VisionResult } from '@/lib/ai/visionSchema';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

const recipe = (id: string, difficulty: KbEntry['difficulty'], body: string): KbEntry =>
  ({ id, kind: 'redesign', title: `Recipe ${id}`, body, tags: [], difficulty, status: 'reviewed' });

const vision: VisionResult = {
  is_garment: true, garment_type: 'shirt', category: 'top', parts: { collar: 'point-collar' }, pattern: 'stripes',
  colors: [{ name: 'Navy', hex: '#1f2a44' }], fabric_guess: { value: 'chambray', confidence: 0.5, alternatives: ['denim', 'twill'] },
  condition_notes: '', visible_techniques: [], tags: [], named_styles: [{ style: 'breton-stripe', confidence: 0.6 }],
};

const base: AnalyzeResponse = {
  scanId: 'scan-1', vision, needsFabricConfirm: true, fabric: 'linen',
  match: {
    history: [], fabricNotes: [], garmentNote: null, freeRecipeId: 'a',
    // As the server sends it to a free user: 'b' is already redacted to a LockedRecipe.
    recipes: [recipe('a', 'beginner', 'Crop it. Then hem.'), { id: 'b', kind: 'redesign', title: 'Recipe b', difficulty: 'advanced', teaser: 'Rebuild the yoke.' }],
    styleQuestions: [{ style: 'breton-stripe', confidence: 0.6 }],
  },
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ResultView: About this garment', () => {
  const note: KbEntry = {
    id: 'g', kind: 'garment', title: 'About the shirt', body: '', tags: ['shirt'], status: 'reviewed', garmentType: 'shirt',
    parts: ['collar', 'yoke', 'cuffs'], construction: 'Two fronts and a back joined at the shoulders. Sleeves are set in.',
  };
  it('shows the parts and how it is built when there is a reviewed garment note', () => {
    render(<ResultView result={{ ...base, match: { ...base.match, garmentNote: note } }} heroSrc="blob:x" isCutout />);
    expect(screen.getByText('About this garment.')).toBeTruthy();
    expect(screen.getByText(/Its main parts: collar, yoke, cuffs\. Two fronts and a back joined at the shoulders\./)).toBeTruthy();
  });
  it('shows nothing when there is none', () => {
    render(<ResultView result={base} heroSrc="blob:x" isCutout />);
    expect(screen.queryByText('About this garment.')).toBeNull();
  });
});

describe('ResultView', () => {
  it('renders the hero, swatches, prompts, empty history copy, free and locked recipes', () => {
    render(<ResultView result={base} heroSrc="blob:x" isCutout />);
    expect(screen.getByRole('img', { name: 'Your shirt' })).toBeTruthy();
    expect(screen.getByText('Navy')).toBeTruthy();
    expect(screen.getByText('Which fabric is it?')).toBeTruthy();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Add to closet', 'Not right? Edit fabric, fibre or type', 'Chambray', 'Denim', 'Twill', 'Yes', 'No', 'Unlock every Recipe · $7.99/month']);
    expect(screen.getByText('Is this Breton stripe?')).toBeTruthy();
    expect(screen.getByText('No verified history for this piece yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /open the free guide/i }).getAttribute('href')).toBe('/guide/scan-1/a');
    const locked = screen.getByRole('article', { name: 'Recipe b (Premium)' });
    expect(locked.textContent).toContain('Rebuild the yoke.');
    expect(locked.querySelector('a')).toBeNull();
  });

  it('unredacted recipes (premium response) get open cards', () => {
    const full = { ...base, match: { ...base.match, recipes: [recipe('a', 'beginner', 'Crop it.'), recipe('b', 'advanced', 'Rebuild the yoke. Long steps follow.')] } };
    render(<ResultView result={full} heroSrc="blob:x" isCutout />);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/guide/scan-1/a', '/guide/scan-1/b']);
  });

  it('history shows its sources', () => {
    const h: KbEntry = { id: 'h', kind: 'history', title: 'The Breton shirt', body: 'Navy issue, 1858.', tags: [], status: 'reviewed',
      sources: [{ citation: 'Museum record', url: 'https://example.org/breton', accessed: '2026-11-01' }] };
    render(<ResultView result={{ ...base, match: { ...base.match, history: [h] } }} heroSrc="blob:x" isCutout />);
    expect(screen.getByRole('link', { name: 'Museum record' }).getAttribute('href')).toBe('https://example.org/breton');
    expect(screen.queryByText('No verified history for this piece yet.')).toBeNull();
  });

  it('confirming a fabric posts a correction and hides the prompt', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ match: base.match, needsFabricConfirm: false }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ResultView result={base} heroSrc="blob:x" isCutout />);
    fireEvent.click(screen.getByRole('button', { name: 'Denim' }));
    await waitFor(() => expect(screen.queryByText('Which fabric is it?')).toBeNull());
    expect(JSON.parse((fetchMock.mock.calls.find((c) => (c as unknown as [string, RequestInit?])[1]?.body) as unknown as [string, RequestInit])[1].body as string))
      .toEqual({ scanId: 'scan-1', field: 'fabric', value: 'denim' });
  });

  it('the edit control is always available and corrects the garment type', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ match: base.match, needsFabricConfirm: false }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ResultView result={{ ...base, needsFabricConfirm: false }} heroSrc="blob:x" isCutout />);
    fireEvent.click(screen.getByRole('button', { name: 'Not right? Edit fabric, fibre or type' }));
    fireEvent.change(screen.getByLabelText('Garment type'), { target: { value: 'Blouse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save type' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Blouse'));
    expect(JSON.parse((fetchMock.mock.calls.find((c) => (c as unknown as [string, RequestInit?])[1]?.body) as unknown as [string, RequestInit])[1].body as string))
      .toEqual({ scanId: 'scan-1', field: 'garment_type', value: 'Blouse' });
  });

  it('the edit control corrects a confidently-wrong fabric from the fabric list', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ match: base.match, needsFabricConfirm: false }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const sure = { ...base, needsFabricConfirm: false, vision: { ...vision, fabric_guess: { ...vision.fabric_guess, confidence: 0.95 } } };
    render(<ResultView result={sure} heroSrc="blob:x" isCutout />);
    fireEvent.click(screen.getByRole('button', { name: 'Not right? Edit fabric, fibre or type' }));
    fireEvent.change(screen.getByLabelText('Fabric'), { target: { value: 'velvet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save fabric' }));
    await waitFor(() => expect(screen.getByTestId('material-line').textContent).toBe('Velvet · Linen'));
    expect(JSON.parse((fetchMock.mock.calls.find((c) => (c as unknown as [string, RequestInit?])[1]?.body) as unknown as [string, RequestInit])[1].body as string))
      .toEqual({ scanId: 'scan-1', field: 'fabric', value: 'velvet' });
  });

  it('upgrading from the result re-fetches the same scan instead of reloading the page', async () => {
    const unlocked = { ...base.match, recipes: [recipe('a', 'beginner', 'Crop it.'), recipe('b', 'advanced', 'Rebuild the yoke. Long steps follow.')] };
    const fetchMock = vi.fn(async (url: string) => url === '/api/premium'
      ? new Response(JSON.stringify({ isPremium: true }), { status: 200 })
      : new Response(JSON.stringify({ ...base, match: unlocked }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const source = { imagePath: 'u/1.jpg', cutoutPath: 'u/1-cutout.png', imageHash: 'h' };
    render(<ResultView result={base} heroSrc="blob:x" isCutout source={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock every Recipe · $7.99/month' }));
    await waitFor(() => expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/guide/scan-1/a', '/guide/scan-1/b']));
    const analyze = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u]) => u === '/api/analyze')!;
    expect(JSON.parse(analyze[1].body as string)).toEqual(source);
    expect(reload).not.toHaveBeenCalled();
  });
});

// Owner's guide (2026-12-01): a plain jersey jumpsuit showed "No verified history for this piece yet." with no
// Named Style. The garment type's own sourced history, or the fabric's, now fills the History section.
describe('ResultView: garment and fabric history', () => {
  const two = [
    { citation: 'Uffizi Galleries, "Trouser suit by Thayaht"', url: 'https://www.uffizi.it/en/artworks/tuta-thayaht-en', accessed: '2026-12-01' },
    { citation: 'Wikipedia, "Thayaht"', url: 'https://en.wikipedia.org/wiki/Thayaht', accessed: '2026-12-01' },
  ];
  const jumpsuit: KbEntry = {
    id: 'g', kind: 'garment', title: 'Jumpsuit', body: '', tags: ['jumpsuit'], status: 'reviewed', garmentType: 'jumpsuit',
    parts: ['bodice', 'legs'], construction: 'A bodice joined to trousers at the waist.', history: 'Thayaht designed the TuTa in 1920.', historySources: two,
  };
  const plain = { ...base, match: { ...base.match, styleQuestions: [] } };

  it('shows the garment type\'s history with its sources instead of "no verified history"', () => {
    render(<ResultView result={{ ...plain, match: { ...plain.match, garmentNote: jumpsuit } }} heroSrc="blob:x" isCutout />);
    expect(screen.getByText('Thayaht designed the TuTa in 1920.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Wikipedia, "Thayaht"' }).getAttribute('href')).toBe('https://en.wikipedia.org/wiki/Thayaht');
    expect(screen.queryByText('No verified history for this piece yet.')).toBeNull();
  });

  it('a garment history with only one source site is not shown', () => {
    const oneSite = { ...jumpsuit, historySources: [two[1], { ...two[1], citation: 'Wikipedia again', url: 'https://en.wikipedia.org/wiki/Jumpsuit' }] };
    render(<ResultView result={{ ...plain, match: { ...plain.match, garmentNote: oneSite } }} heroSrc="blob:x" isCutout />);
    expect(screen.queryByText('Thayaht designed the TuTa in 1920.')).toBeNull();
    expect(screen.getByText('No verified history for this piece yet.')).toBeTruthy();
  });

  it('a fabric profile with history counts too: no "no verified history" above it', () => {
    const linen: KbEntry = { id: 'f', kind: 'fabric', title: 'Linen', body: 'Flax.', tags: ['linen'], status: 'reviewed', fabric: 'linen',
      materialKind: 'fibre', history: 'Flax is one of the oldest textile fibres.', historySources: two };
    render(<ResultView result={{ ...plain, fabric: 'linen', material: { fabric: null, fibre: 'linen', fibreSource: 'vision', seenAs: null, composition: null },
      match: { ...plain.match, fabricNotes: [linen] } }} heroSrc="blob:x" isCutout />);
    expect(screen.getByText('Flax is one of the oldest textile fibres.')).toBeTruthy();
    expect(screen.queryByText('No verified history for this piece yet.')).toBeNull();
  });
});
