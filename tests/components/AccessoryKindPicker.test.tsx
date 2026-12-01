// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { AccessoryKindPicker, ACCESSORY_KINDS, withKindTag } from '@/components/AccessoryKindPicker';

afterEach(cleanup);

// Owner, 2026-12-01: upload accessories such as shoes, scarves and earrings. Saying what it is places it on the
// figure (shoes at the feet, earrings at the ears) and names it for the cut-out.
describe('AccessoryKindPicker', () => {
  it('offers the kinds of accessory and reports the choice', () => {
    const onChange = vi.fn();
    render(<AccessoryKindPicker value={null} onChange={onChange} />);
    // Nothing is chosen yet, not even Other.
    for (const b of screen.getAllByRole('button')) expect(b.getAttribute('aria-pressed')).toBe('false');
    for (const label of ['Shoes', 'Bag', 'Scarf', 'Hat', 'Belt', 'Earrings', 'Necklace', 'Bracelet', 'Watch', 'Sunglasses', 'Other']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Earrings' }));
    expect(onChange).toHaveBeenCalledWith('earrings');
  });

  it('marks the chosen kind', () => {
    render(<AccessoryKindPicker value="shoes" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Shoes' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Bag' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('every kind but Other is a vocabulary tag', async () => {
    const { GENERIC_TAGS } = await import('@/lib/domain/vocabulary');
    for (const k of ACCESSORY_KINDS) if (k.value) expect(GENERIC_TAGS).toContain(k.value);
  });
});

describe('withKindTag', () => {
  it('puts the chosen kind first, once; Other adds nothing', () => {
    expect(withKindTag('shoes', ['leather', 'shoes'])).toEqual(['shoes', 'leather']);
    expect(withKindTag('', ['leather'])).toEqual(['leather']);
  });
});
