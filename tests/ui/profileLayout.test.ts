import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(p, 'utf8');

describe('profile layout', () => {
  const src = read('app/profile/page.tsx');
  const css = read('components/profile.module.css');

  it('a wide main column beside a narrower side column, on shared panels', () => {
    expect(src).toContain('p2.main');
    expect(src).toContain('p2.side');
    expect(src).toContain('ui.panel');
    expect(src).not.toContain('ui.grid2');
    expect(css).toMatch(/\.side\s*\{[^}]*flex:\s*0 0 360px/);
  });

  it('on phones the columns dissolve and sections stack Account, Plan, Password, Activity, Delete', () => {
    const order = (cls: string) => Number(css.match(new RegExp(`\\.${cls}\\s*\\{[^}]*order:\\s*(\\d+)`))?.[1]);
    expect(css).toMatch(/\.main,\s*\.side\s*\{[^}]*display:\s*contents/);
    expect([order('slotAccount'), order('slotPlan'), order('slotPassword'), order('slotActivity'), order('slotDanger')])
      .toEqual([1, 2, 4, 5, 6]);
  });

  it('titles the page with the account name (Profile for guests), no eyebrow or slogan', () => {
    expect(src).not.toContain('Your wardrobe, your record');
    expect(src).not.toContain('<p className={ui.eyebrow}>Profile</p>');
    expect(src).toMatch(/displayName \?\? 'Profile'|'Profile'/);
  });

  it('Activity uses the shared section heading', () => {
    expect(src).toContain('<h2 id="activity-title" className={ui.sectionTitle}>Activity</h2>');
    expect(css).not.toContain('.recordTitle');
  });

  it('dates are quiet sentence-case mono with even figures, rows on the 4px grid', () => {
    const date = css.match(/\.date\s*\{[^}]*\}/)?.[0] ?? '';
    expect(date).not.toContain('uppercase');
    expect(date).not.toContain('letter-spacing');
    expect(date).toContain('tabular-nums');
    expect(date).toContain('var(--text-sm)');
    expect(css.match(/\.row\s*\{[^}]*\}/)?.[0]).toContain('padding: var(--space-3) 0');
  });
});

describe('profile copy', () => {
  it('names the guest section Account, like the signed-in one', () => {
    expect(read('components/profile/GuestCard.tsx')).toContain('>Account</h2>');
  });
  it('short status messages have no trailing period', () => {
    expect(read('components/profile/AccountSection.tsx')).not.toContain('Saved.');
    expect(read('components/profile/PasswordSection.tsx')).not.toContain('Password changed.');
  });
});
