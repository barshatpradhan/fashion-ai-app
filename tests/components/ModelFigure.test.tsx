// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { ModelFigure } from '@/components/ModelFigure';
import { dollLayout, resolveDots, type Slot } from '@/lib/domain/slots';

afterEach(cleanup);

const pieces: { id: string; slot: Slot; name: string; imageUrl: string | null; concept: boolean }[] = [
  { id: 'a', slot: 'top', name: 'Striped shirt', imageUrl: 'https://x/a.png', concept: false },
  { id: 'b', slot: 'bottom', name: 'Wide trousers', imageUrl: null, concept: true },
];
const pct = (s: string) => parseFloat(s);

describe('ModelFigure', () => {
  it('places one layer per piece in its slot box', () => {
    const { container } = render(<ModelFigure pieces={pieces} showDots={false} />);
    const layout = dollLayout(pieces);
    const layers = container.querySelectorAll<HTMLElement>('[data-piece]');
    expect(layers.length).toBe(2);
    for (const el of layers) {
      const b = layout[el.dataset.piece!];
      expect(pct(el.style.left)).toBeCloseTo(b.x * 100);
      expect(pct(el.style.top)).toBeCloseTo(b.y * 100);
      expect(pct(el.style.width)).toBeCloseTo(b.w * 100);
      expect(pct(el.style.height)).toBeCloseTo(b.h * 100);
    }
  });

  it('shows numbered dots at resolved positions and reports clicks', () => {
    const onDot = vi.fn();
    render(<ModelFigure pieces={pieces} showDots onDot={onDot} />);
    const dots = resolveDots(pieces, null);
    const first = screen.getByRole('button', { name: '1, Striped shirt' });
    const second = screen.getByRole('button', { name: '2, Wide trousers' });
    expect(pct(first.style.left)).toBeCloseTo(dots.a.x * 100);
    expect(pct(first.style.top)).toBeCloseTo(dots.a.y * 100);
    expect(pct(second.style.left)).toBeCloseTo(dots.b.x * 100);
    fireEvent.click(second);
    expect(onDot).toHaveBeenCalledWith('b');
  });

  it('has no dot buttons without showDots', () => {
    render(<ModelFigure pieces={pieces} showDots={false} />);
    expect(screen.queryAllByRole('button').length).toBe(0);
  });

  it('badges concept pieces', () => {
    render(<ModelFigure pieces={pieces} showDots={false} />);
    expect(screen.getAllByText('Concept').length).toBe(1);
  });

  // Owner, 2026-12-01: once a look is made the drawn mannequin behind the pieces goes; only the empty stage keeps it.
  it('a look shows only its pieces, without the drawn mannequin', () => {
    const { container } = render(<ModelFigure pieces={pieces} showDots={false} />);
    expect(container.querySelector('svg[data-model]')).toBeNull();
  });

  it('the empty stage keeps the drawn model, hidden from assistive tech', () => {
    const { container } = render(<ModelFigure pieces={[]} showDots={false} />);
    expect(container.querySelector('svg[data-model]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('spins when spinKey changes and clears on animationend', () => {
    const { container, rerender } = render(<ModelFigure pieces={pieces} showDots={false} spinKey={0} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('data-spin')).not.toBe('true');
    rerender(<ModelFigure pieces={pieces} showDots={false} spinKey={1} />);
    expect(root.getAttribute('data-spin')).toBe('true');
    fireEvent.animationEnd(root);
    expect(root.getAttribute('data-spin')).not.toBe('true');
  });

  it('does not spin under reduced motion', () => {
    const orig = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      const { container, rerender } = render(<ModelFigure pieces={pieces} showDots={false} spinKey={0} />);
      rerender(<ModelFigure pieces={pieces} showDots={false} spinKey={1} />);
      expect((container.firstElementChild as HTMLElement).getAttribute('data-spin')).not.toBe('true');
    } finally {
      window.matchMedia = orig;
    }
  });
});

// Owner, 2026-12-01: one uploaded shoe or earring is shown as a pair, the left one mirrored.
describe('ModelFigure: pairs', () => {
  const pair = (slot: 'shoes' | 'ears' | 'hand') => [{ id: 'p', slot, name: 'Piece', imageUrl: 'https://img/p.png', concept: false }];

  it('shows one shoe as a pair: two images, one mirrored', () => {
    const { container } = render(<ModelFigure pieces={pair('shoes')} showDots={false} />);
    const imgs = container.querySelectorAll('[data-piece="p"] img');
    expect(imgs).toHaveLength(2);
    expect(container.querySelectorAll('[data-piece="p"][data-mirrored="true"]')).toHaveLength(1);
  });

  it('shows one earring as a pair too, but a bag once', () => {
    expect(render(<ModelFigure pieces={pair('ears')} showDots={false} />).container.querySelectorAll('[data-piece="p"] img')).toHaveLength(2);
    cleanup();
    expect(render(<ModelFigure pieces={pair('hand')} showDots={false} />).container.querySelectorAll('[data-piece="p"] img')).toHaveLength(1);
  });

  it('a pair still has one dot', () => {
    render(<ModelFigure pieces={pair('shoes')} showDots onDot={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});

// Owner, 2026-12-01: "the shoe should face front all together". Shoes drawn facing the front show that pair once.
describe('ModelFigure: shoes facing the front', () => {
  it('shows the front-facing pair once, unmirrored, in the shoes box', () => {
    const { container } = render(<ModelFigure pieces={[{ id: 's', slot: 'shoes', name: 'Sneakers', imageUrl: 'https://img/side.png', frontUrl: 'https://img/front.png', concept: false }]} showDots={false} />);
    const imgs = container.querySelectorAll('[data-piece="s"] img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute('src')).toBe('https://img/front.png');
    expect(container.querySelector('[data-mirrored="true"]')).toBeNull();
  });
});
