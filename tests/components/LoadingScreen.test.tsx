// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, cleanup } from '@testing-library/react';
import Loading from '@/app/loading';
import { LoadingMark } from '@/components/LoadingMark';

afterEach(cleanup);

describe('loading screen', () => {
  it('route loading shows the revolving logo circle with an announced label', () => {
    render(<Loading />);
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Loading');
    expect(status.querySelector('svg[data-mark]')).toBeTruthy();
  });

  it('the mark takes a custom label', () => {
    render(<LoadingMark label="Opening your closet" />);
    expect(screen.getByRole('status').textContent).toContain('Opening your closet');
  });

  const css = readFileSync('components/loading.module.css', 'utf8');
  it('appears only after a short delay, so quick loads never flash a spinner', () => {
    expect(css).toMatch(/\.loader\s*\{[^}]*opacity:\s*0/);
    expect(css).toMatch(/animation:\s*appear [^;]*0\.3s/);
  });

  it('the circle revolves, and stays still with reduced motion', () => {
    expect(css).toMatch(/\.ring\s*\{[^}]*animation:\s*revolve/);
    expect(css).toMatch(/prefers-reduced-motion[^{]*\{[^]*?\.ring\s*\{[^}]*animation:\s*none/);
  });
});
