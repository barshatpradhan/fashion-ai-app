// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, cleanup, within } from '@testing-library/react';
import { ConceptGallery } from '@/components/ConceptGallery';
import type { ConceptCard } from '@/lib/ui/concepts';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

const card = (id: string, over: Partial<ConceptCard> = {}): ConceptCard => ({
  id, imageUrl: `https://signed/${id}.png`, title: `Recipe ${id}`, createdAt: '2026-11-29T10:00:00Z',
  guideHref: `/guide/s/${id}`, section: 'tops', ...over,
});

afterEach(cleanup);

describe('ConceptGallery (AI concepts)', () => {
  it('three sections in order, each headed with its count', () => {
    render(<ConceptGallery concepts={[card('a'), card('b'), card('c', { section: 'accessories' })]} />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Tops2', 'Bottoms0', 'Accessories1']);
  });

  it('every card shows the Concept badge, its recipe title and date, and opens its guide', () => {
    render(<ConceptGallery concepts={[card('a', { title: 'Sashiko-mended denim jacket' }), card('b', { section: 'bottoms' })]} />);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    for (const l of links) expect(within(l).getByText('Concept')).toBeTruthy();
    const jacket = screen.getByRole('link', { name: /Sashiko-mended denim jacket/ });
    expect(jacket.getAttribute('href')).toBe('/guide/s/a');
    expect(within(jacket).getByText('29 Nov 2026')).toBeTruthy();
    expect(within(jacket).getByRole('img').getAttribute('loading')).toBe('lazy');
  });

  it('a card with no guide still shows (with its badge), just not as a link', () => {
    render(<ConceptGallery concepts={[card('a', { guideHref: null, title: 'Denim tote', section: 'accessories' })]} />);
    expect(screen.queryByRole('link')).toBeNull();
    const item = screen.getByText('Denim tote').closest('li')!;
    expect(within(item).getByText('Concept')).toBeTruthy();
  });

  it('each empty section says so in one quiet line', () => {
    render(<ConceptGallery concepts={[card('a')]} />);
    expect(screen.getByText('No bottoms yet. Remake trousers, shorts or a skirt to see its concept here.')).toBeTruthy();
    expect(screen.getByText(/^No accessories yet\./)).toBeTruthy();
    expect(screen.queryByText(/^No tops yet/)).toBeNull();
  });

  it('cards are square and section headings stick to the top while their section scrolls', () => {
    const css = readFileSync('components/concepts.module.css', 'utf8');
    expect(css).toMatch(/\.frame\s*\{[^}]*aspect-ratio:\s*1/);
    expect(css).toMatch(/\.heading\s*\{[^}]*position:\s*sticky/);
    expect(css).toMatch(/\.frame img\s*\{[^}]*object-fit:\s*contain/);
  });
});
