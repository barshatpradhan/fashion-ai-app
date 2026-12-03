// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { ClosetRoom } from '@/components/ClosetRoom';
import type { ClosetGarment } from '@/lib/db/closet';

const g = (id: string, over: Partial<ClosetGarment> = {}): ClosetGarment => ({
  id, category: 'clothing', name: `Piece ${id}`, imageKind: 'photo', tags: ['cotton'], status: 'active',
  isUpcycled: false, scanId: null, recipeId: null, createdAt: '2026-11-22T00:00:00Z', imageUrl: null, needsCutout: false, ...over,
});
const room = () => screen.getByTestId('closet-room');
const menu = () => screen.getByRole('group', { name: 'Closet sections' });
const PIECES = [
  g('tee', { name: 'White tee' }), g('jeans', { name: 'Wide jeans' }),
  g('belt', { category: 'accessory', name: 'Woven belt' }), g('boots', { name: 'Leather boots' }),
];

afterEach(cleanup);

describe('ClosetRoom: sections and the menu', () => {
  it('shows only sections that have pieces, and the menu offers All plus each of them', () => {
    render(<ClosetRoom garments={[g('tee', { name: 'Tee' })]} />);
    expect(within(menu()).getAllByRole('button').map((b) => b.textContent)).toEqual(['All', 'Rail']);
    expect(screen.queryByRole('region', { name: 'Shelf' })).toBeNull();
  });

  it('starts on the overview and the menu moves the camera to a section', () => {
    render(<ClosetRoom garments={PIECES} />);
    expect(room().getAttribute('data-view')).toBe('all');
    expect(within(menu()).getAllByRole('button').map((b) => b.textContent)).toEqual(['All', 'Rail', 'Shelf', 'Shoes']);
    fireEvent.click(within(menu()).getByRole('button', { name: 'Shelf' }));
    expect(room().getAttribute('data-view')).toBe('shelf');
    expect(within(menu()).getByRole('button', { name: 'Shelf' }).getAttribute('aria-pressed')).toBe('true');
    // The camera is a transform driven by the section's place in the room (no layout animation).
    expect(room().style.getPropertyValue('--i')).toBe('1');
    expect(room().style.getPropertyValue('--n')).toBe('3');
    fireEvent.click(within(menu()).getByRole('button', { name: 'All' }));
    expect(room().getAttribute('data-view')).toBe('all');
  });

  it('pieces sit in their sections: rail, shelf, shoes', () => {
    render(<ClosetRoom garments={PIECES} />);
    expect(within(screen.getByRole('region', { name: 'Rail' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['White tee', 'Wide jeans']);
    expect(within(screen.getByRole('region', { name: 'Shelf' })).getByRole('button', { name: 'Woven belt, accessory' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Shoes' })).getByRole('button', { name: 'Leather boots' })).toBeTruthy();
  });
});

describe('ClosetRoom: realistic sizes', () => {
  it('each piece is drawn at its typical real size (cm) on one shared scale, not stretched to the same box', () => {
    render(<ClosetRoom garments={[g('j', { name: 'Denim jacket' }), g('p', { name: 'Black jeans' })]} />);
    const [jacket, jeans] = screen.getAllByTestId('piece-figure');
    expect([jacket.style.getPropertyValue('--w'), jacket.style.getPropertyValue('--h')]).toEqual(['58', '70']);
    expect([jeans.style.getPropertyValue('--w'), jeans.style.getPropertyValue('--h')]).toEqual(['44', '105']);
    const css = readFileSync('components/closetRoom.module.css', 'utf8');
    expect(css).toMatch(/\.figure\s*\{[^}]*width:\s*calc\(var\(--w[^)]*\)\s*\*\s*var\(--k\)/);
  });
});

describe('ClosetRoom: pointer and keyboard', () => {
  it('hover or focus names the piece under its section', () => {
    render(<ClosetRoom garments={PIECES} />);
    const rail = screen.getByRole('region', { name: 'Rail' });
    const caption = within(rail).getByTestId('section-caption');
    expect(caption.textContent).toBe('2 pieces');
    fireEvent.mouseEnter(within(rail).getByRole('button', { name: 'Wide jeans' }));
    expect(caption.textContent).toBe('Wide jeans');
    fireEvent.focus(within(rail).getByRole('button', { name: 'White tee' }));
    expect(caption.textContent).toBe('White tee');
  });

  it('arrow keys move along a section (wrapping); Enter opens; Escape closes and returns focus', () => {
    render(<ClosetRoom garments={PIECES} />);
    const tee = screen.getByRole('button', { name: 'White tee' });
    tee.focus();
    fireEvent.keyDown(tee, { key: 'ArrowRight' });
    const jeans = screen.getByRole('button', { name: 'Wide jeans' });
    expect(document.activeElement).toBe(jeans);
    fireEvent.keyDown(jeans, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tee);
    fireEvent.click(jeans); // Enter on a button is a click
    expect(screen.getByRole('dialog', { name: 'Wide jeans' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Wide jeans' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(jeans);
  });
});

describe('ClosetRoom: the zoomed piece', () => {
  it('shows the piece with its details and place, and previous/next step through every piece', () => {
    render(<ClosetRoom garments={[...PIECES.slice(0, 3), g('re', { name: 'Remade skirt', isUpcycled: true, tags: ['skirt', 'denim'] })]} />);
    fireEvent.click(screen.getByRole('button', { name: 'White tee' }));
    let view = screen.getByRole('dialog', { name: 'White tee' });
    expect(within(view).getByText('01 / 04')).toBeTruthy();
    expect(within(view).getByText(/^Clothing/)).toBeTruthy();
    // Room order: the rail (tee, jeans, skirt), then the shelf (belt). Previous from the first wraps to the last.
    fireEvent.click(within(view).getByRole('button', { name: 'Previous piece' }));
    view = screen.getByRole('dialog', { name: 'Woven belt' });
    expect(within(view).getByText('04 / 04')).toBeTruthy();
    expect(within(view).getByText(/^Accessory/)).toBeTruthy();
    fireEvent.click(within(view).getByRole('button', { name: 'Previous piece' }));
    view = screen.getByRole('dialog', { name: 'Remade skirt' });
    expect(within(view).getByText('03 / 04')).toBeTruthy();
    fireEvent.click(within(view).getByRole('button', { name: 'Next piece' }));
    expect(screen.getByRole('dialog', { name: 'Woven belt' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Previous piece' }));
    view = screen.getByRole('dialog', { name: 'Remade skirt' });
    expect(within(view).getByText(/made by you/)).toBeTruthy();
    expect(within(view).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Skirt', 'Denim']);
  });

  it('Close (×) lets go and returns focus to the piece', () => {
    render(<ClosetRoom garments={PIECES} />);
    const belt = screen.getByRole('button', { name: 'Woven belt, accessory' });
    fireEvent.click(belt);
    expect(room().getAttribute('data-open')).toBe('true');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(room().getAttribute('data-open')).toBeNull();
    expect(document.activeElement).toBe(belt);
  });

  it('delete still asks in-page before calling onDelete', async () => {
    const onDelete = vi.fn(async () => {});
    const confirmSpy = vi.spyOn(window, 'confirm');
    render(<ClosetRoom garments={PIECES} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button', { name: 'White tee' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete piece' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith('tee'));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('a Concept picture keeps its Concept badge in the room and when zoomed', () => {
    render(<ClosetRoom garments={[g('c', { imageKind: 'concept', name: 'Remade top' })]} />);
    const tile = screen.getByRole('button', { name: 'Remade top, concept image' });
    expect(within(tile).getByText('Concept')).toBeTruthy();
    fireEvent.click(tile);
    expect(within(screen.getByRole('dialog')).getByText('Concept')).toBeTruthy();
  });

  it('never shows anything about shopping', () => {
    render(<ClosetRoom garments={PIECES} />);
    fireEvent.click(screen.getByRole('button', { name: 'White tee' }));
    expect(document.body.textContent).not.toMatch(/\b(price|size|quantity|add to bag|checkout|buy)\b/i);
  });
});

describe('ClosetRoom: motion', () => {
  const css = readFileSync('components/closetRoom.module.css', 'utf8');
  it('the camera moves by transform with the one easing curve', () => {
    expect(css).toMatch(/\.world\s*\{[^}]*transition:\s*transform var\(--dur-base\) var\(--ease-smooth\)/);
  });
  it('reduced motion jumps straight to the section (no camera transition)', () => {
    expect(css).toMatch(/prefers-reduced-motion[^{]*\{[^]*?\.world[^{]*\{[^}]*transition:\s*none/);
  });
});

// Owner, 2026-12-03: a piece with part of it missing from view shows its AI-completed picture in the closet; the
// zoomed view says so, can show the real photo, and offers "Complete this piece" / "Redo".
describe('ClosetRoom: completed pieces', () => {
  const imgSrcs = (el: HTMLElement) => [...el.querySelectorAll('img')].map((i) => i.getAttribute('src'));
  const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('the room shows the completed picture when there is one, else the photo', () => {
    render(<ClosetRoom garments={[
      g('j', { name: 'Jeans', imageUrl: 'https://p/j.png', completeUrl: 'https://p/j-complete.png' }),
      g('t', { name: 'Tee', imageUrl: 'https://p/t.png' }),
    ]} />);
    expect(imgSrcs(screen.getByRole('region', { name: 'Rail' }))).toEqual(['https://p/j-complete.png', 'https://p/t.png']);
  });

  it('the zoomed view labels a completed piece, toggles to the real photo, and can redo', async () => {
    const onComplete = vi.fn(async () => {});
    render(<ClosetRoom garments={[g('j', { name: 'Jeans', imageUrl: 'https://p/j.png', completeUrl: 'https://p/j-complete.png' })]} onComplete={onComplete} />);
    open('Jeans');
    const dialog = screen.getByRole('dialog', { name: 'Jeans' });
    expect(within(dialog).getByText('Completed by AI from your photo')).toBeTruthy();
    expect(imgSrcs(dialog)).toContain('https://p/j-complete.png');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show my photo' }));
    expect(imgSrcs(dialog)).toContain('https://p/j.png');
    expect(within(dialog).getByRole('button', { name: 'Show completed' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Redo' }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith('j'));
  });

  it('a clothing photo piece without one offers "Complete this piece", busy while it runs', async () => {
    let finish!: () => void;
    const onComplete = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    render(<ClosetRoom garments={[g('j', { name: 'Jeans', imageUrl: 'https://p/j.png' })]} onComplete={onComplete} />);
    open('Jeans');
    const dialog = screen.getByRole('dialog', { name: 'Jeans' });
    expect(within(dialog).queryByText('Completed by AI from your photo')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Complete this piece' }));
    expect(onComplete).toHaveBeenCalledWith('j');
    expect(within(dialog).getByRole('button', { name: 'Completing…' })).toBeTruthy();
    finish();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Complete this piece' })).toBeTruthy());
  });

  it('a failed completion says so', async () => {
    render(<ClosetRoom garments={[g('j', { name: 'Jeans', imageUrl: 'https://p/j.png' })]} onComplete={async () => { throw new Error('ai_busy'); }} />);
    open('Jeans');
    fireEvent.click(screen.getByRole('button', { name: 'Complete this piece' }));
    expect(await screen.findByText('We could not complete this piece. Please try again.')).toBeTruthy();
  });

  it('accessories, concept pieces and shoes get no complete button', () => {
    render(<ClosetRoom garments={[
      g('b', { category: 'accessory', name: 'Tote' }), g('c', { name: 'Cropped tee', imageKind: 'concept' }), g('s', { name: 'Leather boots' }),
    ]} onComplete={vi.fn()} />);
    for (const name of ['Tote, accessory', 'Cropped tee, concept image', 'Leather boots']) {
      open(name);
      expect(screen.queryByRole('button', { name: 'Complete this piece' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    }
  });
});

// Final review, 2026-12-03: the button spends an Upload, so it says so, and a refusal says why (not "try again").
describe('ClosetRoom: completing costs an Upload', () => {
  it('says it uses an upload, and shows the reason a completion was refused', async () => {
    const { CompleteError } = await import('@/lib/ui/closet');
    render(<ClosetRoom garments={[g('j', { name: 'Jeans', imageUrl: 'https://p/j.png' })]}
      onComplete={async () => { throw new CompleteError('You have no uploads left. One comes back in 2 days.'); }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Jeans' }));
    expect(screen.getByText('Uses 1 upload.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Complete this piece' }));
    expect(await screen.findByText('You have no uploads left. One comes back in 2 days.')).toBeTruthy();
  });

  it('stepping to another piece while one completes does not carry its busy state or error over', async () => {
    const onComplete = vi.fn(() => new Promise<void>(() => {}));
    render(<ClosetRoom garments={[g('a', { name: 'Jeans', imageUrl: 'https://p/a.png' }), g('b', { name: 'Trousers', imageUrl: 'https://p/b.png' })]} onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Jeans' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete this piece' }));
    expect(screen.getByRole('button', { name: 'Completing…' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next piece' }));
    const dialog = screen.getByRole('dialog', { name: 'Trousers' });
    expect((within(dialog).getByRole('button', { name: 'Complete this piece' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
