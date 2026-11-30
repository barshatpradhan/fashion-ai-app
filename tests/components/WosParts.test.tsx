// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { OccasionPicker } from '@/components/OccasionPicker';
import { IdleStage } from '@/components/IdleStage';

afterEach(cleanup);

describe('OccasionPicker', () => {
  it('offers Any plus every occasion as one tap each, Any chosen by default', () => {
    render(<OccasionPicker value="" onChange={() => {}} />);
    const group = screen.getByRole('group', { name: 'Occasion' });
    const options = within(group).getAllByRole('button');
    expect(options.map((b) => b.textContent)).toEqual(['Any', 'Everyday', 'Work', 'Weekend', 'Evening', 'Event']);
    expect(options[0].getAttribute('aria-pressed')).toBe('true');
    expect(options.filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  });

  it('reports the chosen occasion, and Any as empty', () => {
    const onChange = vi.fn();
    render(<OccasionPicker value="work" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Work' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Evening' }));
    expect(onChange).toHaveBeenLastCalledWith('evening');
    fireEvent.click(screen.getByRole('button', { name: 'Any' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('locks while styling', () => {
    render(<OccasionPicker value="" onChange={() => {}} disabled />);
    for (const b of screen.getAllByRole('button')) expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('IdleStage', () => {
  it('shows the drawn model on the stage with one quiet line', () => {
    const { container } = render(<IdleStage />);
    expect(container.querySelector('svg[data-model]')).toBeTruthy();
    expect(screen.getByText('Your three looks will stand here')).toBeTruthy();
  });
});

describe('WOS page head', () => {
  const src = readFileSync('app/wos/page.tsx', 'utf8');
  it('is titled Wardrobe OS, with a plain line and no WOS eyebrow', () => {
    expect(src).toContain('>Wardrobe OS</h1>');
    expect(src).toContain('Three outfits from pieces you already own');
    expect(src).not.toContain('Each one uses 1 look');
    expect(src).not.toContain('className={ui.eyebrow}>WOS<');
  });
  it('uses the option row, not a dropdown, and shows the idle stage before styling', () => {
    expect(src).toContain('<OccasionPicker');
    expect(src).not.toContain('<select');
    expect(src).toContain('<IdleStage');
  });
});

describe('Looks carousel arrows', () => {
  it('uses line icons, not the ‹ › characters', () => {
    const src = readFileSync('components/LooksCarousel.tsx', 'utf8');
    expect(src).not.toMatch(/>‹<|>›</);
    expect(src).toContain('ChevronIcon');
  });
});
