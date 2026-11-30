import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import nextConfig from '../../next.config';

describe('WOS page route', () => {
  it('lives at /wos (the old /looks page folder is gone)', () => {
    expect(existsSync('app/wos/page.tsx')).toBe(true);
    expect(existsSync('app/looks/page.tsx')).toBe(false);
  });

  it('titles the page Wardrobe OS (the nav tab says WOS)', () => {
    expect(readFileSync('app/wos/page.tsx', 'utf8')).toContain('>Wardrobe OS</h1>');
  });

  it('sends old /looks links to /wos', async () => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: '/looks', destination: '/wos', permanent: true }),
      expect.objectContaining({ source: '/looks/:path*', destination: '/wos/:path*', permanent: true }),
    ]));
  });
});
