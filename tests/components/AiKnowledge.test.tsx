// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { AiKnowledge } from '@/components/AiKnowledge';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const note = (word: string, o: object = {}) => ({
  kind: 'fabric', word, summary: `${word} is a fabric.`, made: 'Knitted.', recognise: 'Stretches.', care: 'Wash cool.',
  history: `${word} began long ago.`, model: 'm',
  sources: [{ citation: 'CAMEO', url: 'https://cameo.mfa.org/wiki/x' }, { citation: 'FIT', url: 'https://exhibitions.fitnyc.edu/y' }], ...o,
});

describe('AiKnowledge', () => {
  it('fetches each missing subject and labels the notes as AI-written, not yet verified, with sources', async () => {
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify({ note: note(new URL(url, 'http://x').searchParams.get('word')!) })));
    vi.stubGlobal('fetch', fetchMock);
    render(<AiKnowledge subjects={[{ kind: 'fabric', word: 'crepe', historyOnly: false }, { kind: 'garment', word: 'jumpsuit', historyOnly: true }]} />);
    await waitFor(() => expect(screen.getByText('crepe is a fabric.')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/api/knowledge?kind=fabric&word=crepe');
    expect(fetchMock).toHaveBeenCalledWith('/api/knowledge?kind=garment&word=jumpsuit');
    expect(screen.getByText(/AI-written from web sources, not yet verified/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'CAMEO' })[0].getAttribute('href')).toBe('https://cameo.mfa.org/wiki/x');
    // historyOnly: the knowledge base already describes the jumpsuit; only its history comes from the AI.
    await waitFor(() => expect(screen.getByText('jumpsuit began long ago.')).toBeTruthy());
    expect(screen.queryByText('jumpsuit is a fabric.')).toBeNull();
  });

  it('shows nothing for a subject the AI could not write, and nothing at all with no subjects', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'knowledge_unavailable' }), { status: 502 })));
    const { container } = render(<AiKnowledge subjects={[{ kind: 'fabric', word: 'crepe', historyOnly: false }]} />);
    await waitFor(() => expect(screen.queryByText(/Looking this up/)).toBeNull());
    expect(container.textContent).toBe('');
    cleanup();
    const empty = render(<AiKnowledge subjects={[]} />);
    expect(empty.container.textContent).toBe('');
  });

  it('a history-only subject with no history shows nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ note: note('jumpsuit', { history: '' }) }))));
    const { container } = render(<AiKnowledge subjects={[{ kind: 'garment', word: 'jumpsuit', historyOnly: true }]} />);
    await waitFor(() => expect(screen.queryByText(/Looking this up/)).toBeNull());
    expect(container.textContent).toBe('');
  });
});
