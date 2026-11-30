/**
 * Mobile screenshots of every screen and its main states, plus a contact sheet.
 *   npm run screens:mobile
 * Output: docs/screenshots/mobile/<name>.png (first screen) and <name>-full.png (whole page), and index.html.
 *
 * - Phone: 390x844 @3x, touch, mobile UA, light scheme, reduced motion (still ring and scan line).
 * - Signs in as the demo account through /demo?key=... The key is never printed, logged or saved.
 * - Reuses a running dev server (REVIVO on :3000-3010) or starts one on a free port and stops it after.
 * - No paid AI calls on re-runs:
 *     scan-working  the photo upload and /api/analyze are intercepted (nothing stored, no scan, no AI);
 *     scan-result   a demo scan reopened from Recent scans (hash cache, no AI);
 *     guide         stored guide and Concept (the first run may draw one Concept if the stored one is outdated);
 *     looks         the first run makes one real "Style me" and keeps its answer in .cache/screens/; later
 *                   runs replay that answer instead of calling the AI.
 *   New AI outputs for the demo account are counted before and after, and reported.
 * - Guest screens use one guest session kept in .cache/screens/ (so at most one guest user is ever created).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { chromium, devices, type BrowserContext, type Page } from 'playwright';
import { adminClient } from '@/lib/db/admin';

const ROOT = process.cwd();
const OUT = join(ROOT, 'docs', 'screenshots', 'mobile');
const CACHE = join(ROOT, '.cache', 'screens');
const GUEST_STATE = join(CACHE, 'guest-state.json');
const LOOKS_ANSWER = join(CACHE, 'looks-style.json');
const SCAN_PHOTO = ['tests/fixtures/ai/striped-tee.jpg', 'tests/fixtures/ai/white-tee.jpeg'].map((p) => join(ROOT, p)).find(existsSync);

const DEMO_KEY = (process.env.DEMO_KEY ?? '').trim();
const DEMO_USER_ID = (process.env.DEMO_USER_ID ?? '').trim();
/** Anything printed goes through this, so the demo key can never reach the terminal. */
const safe = (s: string) => (DEMO_KEY ? s.split(DEMO_KEY).join('<DEMO_KEY>') : s).replace(/key=[^&\s"']+/g, 'key=<hidden>');
const log = (s: string) => console.log(safe(s));

type Shot = { file: string; screen: string; state: string };
const shots: Shot[] = [];
const skipped: { screen: string; reason: string }[] = [];
const notes: string[] = [];

// ------------------------------------------------------------------ dev server
async function isRevivo(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(4000) });
    return (await res.text()).includes('<title>REVIVO');
  } catch {
    return false;
  }
}
const portFree = (port: number) => new Promise<boolean>((resolve) => {
  const s = createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)));
  s.listen(port, '127.0.0.1');
});

async function devServer(): Promise<{ base: string; stop: () => void }> {
  for (let p = 3000; p <= 3010; p++) {
    if (await isRevivo(p)) {
      log(`Using the dev server already running on :${p}.`);
      return { base: `http://localhost:${p}`, stop: () => undefined };
    }
  }
  if (existsSync(join(ROOT, '.next', 'trace')) && !(await portFree(3000))) {
    throw new Error('Port 3000 is busy with something that is not REVIVO; stop it or free the port first.');
  }
  let port = 3000;
  while (!(await portFree(port))) port++;
  log(`Starting the dev server on :${port}...`);
  const child: ChildProcess = spawn('npx', ['next', 'dev', '-p', String(port)], { cwd: ROOT, shell: true, stdio: 'ignore', env: process.env });
  const stop = () => {
    if (child.pid === undefined) return;
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: true });
    else child.kill('SIGTERM');
  };
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (await isRevivo(port)) return { base: `http://localhost:${port}`, stop };
    await new Promise((r) => setTimeout(r, 1500));
  }
  stop();
  throw new Error('The dev server did not start within 3 minutes.');
}

// ------------------------------------------------------------------ capture
const PHONE = {
  ...devices['iPhone 13'],
  viewport: { width: 390, height: 844 },
  screen: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  colorScheme: 'light' as const,
  reducedMotion: 'reduce' as const,
  locale: 'en-GB',
};

/** Next.js's development badge is not part of the app: hidden in every capture. */
const HIDE_DEV_BADGE = `
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = 'nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; }';
    document.head.appendChild(style);
  });`;
async function phoneContext(browser: import('playwright').Browser, extra: Parameters<import('playwright').Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext({ ...PHONE, ...extra });
  await ctx.addInitScript(HIDE_DEV_BADGE);
  return ctx;
}

/** Network idle, fonts loaded, every <img> decoded (lazy ones too: the page is walked to the bottom once). */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 45_000 }).catch(() => notes.push(`${page.url().split('?')[0]}: network never went idle (captured anyway)`));
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    window.scrollTo(0, 0);
    const imgs = Array.from(document.images);
    await Promise.all(imgs.map((img) => {
      if (img.complete && img.naturalWidth) return img.decode().catch(() => undefined);
      return new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); setTimeout(r, 15_000); })
        .then(() => img.decode().catch(() => undefined));
    }));
  });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
}

async function shoot(page: Page, name: string, screen: string, state: string, opts: { scrollTo?: string; skipSettle?: boolean } = {}) {
  if (!opts.skipSettle) await settle(page);
  if (opts.scrollTo) await page.locator(opts.scrollTo).first().scrollIntoViewIfNeeded().catch(() => undefined);
  await page.screenshot({ path: join(OUT, `${name}.png`), animations: 'disabled', caret: 'hide' });
  if (opts.scrollTo) await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(OUT, `${name}-full.png`), fullPage: true, animations: 'disabled', caret: 'hide' });
  shots.push({ file: `${name}.png`, screen, state });
  log(`  shot  ${name}`);
}

async function step(screen: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    const msg = safe(err instanceof Error ? err.message.split('\n')[0] : String(err));
    skipped.push({ screen, reason: `failed: ${msg.slice(0, 160)}` });
    log(`  FAIL  ${screen}: ${msg.slice(0, 160)}`);
  }
}

// ------------------------------------------------------------------ data checks
async function demoData() {
  const db = adminClient();
  const count = async (table: 'scans' | 'garments' | 'ai_outputs') => {
    const { count: n, error } = await db.from(table).select('id', { count: 'exact', head: true }).eq('user_id', DEMO_USER_ID);
    if (error) throw new Error(`${table}: ${error.message}`);
    return n ?? 0;
  };
  const [scans, garments, aiOutputs] = await Promise.all([count('scans'), count('garments'), count('ai_outputs')]);
  const { data: guide } = await db.from('guides').select('scan_id, kb_entry_id, scans!inner(user_id)')
    .eq('scans.user_id', DEMO_USER_ID).not('guide_output_id', 'is', null).limit(1).maybeSingle();
  return { scans, garments, aiOutputs, guide: guide as { scan_id: string; kb_entry_id: string } | null };
}

// ------------------------------------------------------------------ screens
async function demoScreens(ctx: BrowserContext, base: string, guide: { scan_id: string; kb_entry_id: string } | null) {
  const page = await ctx.newPage();

  // Sign in through the app's own route. The URL holds the key: errors are sanitised, nothing logs it.
  const res = await page.goto(`${base}/demo?key=${encodeURIComponent(DEMO_KEY)}`, { waitUntil: 'domcontentloaded', timeout: 120_000 })
    .catch(() => { throw new Error('demo sign-in request failed'); });
  if (!res || (res.status() >= 400 && res.status() !== 404)) throw new Error(`demo sign-in answered ${res?.status()}`);
  if (res.status() === 404) throw new Error('demo sign-in refused (DEMO_KEY in .env does not match)');
  await page.waitForURL((u) => !u.pathname.startsWith('/demo'), { timeout: 60_000 });

  await step('home', async () => {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Keep it in the loop' }).waitFor({ timeout: 60_000 });
    await shoot(page, 'home', 'Home', 'ring and hero');
    await shoot(page, 'home-pieces', 'Home', 'dock with the outfit pieces in view', { scrollTo: 'ul[aria-label^="What "]' });
  });

  await step('scan-empty', async () => {
    await page.goto(`${base}/scan`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Scan a garment' }).waitFor({ timeout: 60_000 });
    await shoot(page, 'scan-empty', 'Scan', 'empty viewfinder (with Recent scans)');
  });

  await step('scan-working', async () => {
    if (!SCAN_PHOTO) {
      skipped.push({ screen: 'scan-working', reason: 'no garment photo in tests/fixtures/ai' });
      return;
    }
    // Nothing is stored and nothing is analysed: uploads are answered locally and /api/analyze is held,
    // then answered "busy" (a real answer would be a paid scan of a new photo).
    await page.route('**/storage/v1/object/garments/**', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const key = new URL(route.request().url()).pathname.split('/storage/v1/object/')[1];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ Key: key, Id: 'screenshot' }) });
    });
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => { release = r; });
    let reached: () => void = () => undefined;
    const analyzing = new Promise<void>((r) => { reached = r; });
    await page.route('**/api/analyze', async (route) => {
      reached();
      await held;
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'ai_busy' }) });
    });
    await page.goto(`${base}/scan`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Scan a garment' }).waitFor({ timeout: 60_000 });
    await settle(page);
    await page.locator('#garment-photo').setInputFiles(SCAN_PHOTO);
    await Promise.race([analyzing, new Promise((_, rej) => setTimeout(() => rej(new Error('the scan never reached /api/analyze')), 90_000))]);
    await page.waitForTimeout(400);
    await shoot(page, 'scan-working', 'Scan', 'photo in the viewfinder, scan line, "Reading the garment"', { skipSettle: true });
    release();
    await page.unroute('**/api/analyze');
    await page.unroute('**/storage/v1/object/garments/**');
  });

  await step('scan-result', async () => {
    await page.goto(`${base}/scan`, { waitUntil: 'domcontentloaded' });
    const recent = page.locator('ul[aria-label="Recent scans"] button').first();
    await recent.waitFor({ timeout: 60_000 }).catch(() => { throw new Error('no Recent scans for the demo account'); });
    await recent.click();
    await page.locator('a[href^="/guide/"]').first().waitFor({ timeout: 90_000 });
    await shoot(page, 'scan-result', 'Scan result', 'a demo scan reopened from Recent scans');
  });

  await step('guide', async () => {
    if (!guide) {
      skipped.push({ screen: 'guide', reason: 'the demo account has no stored guide' });
      return;
    }
    await page.goto(`${base}/guide/${guide.scan_id}/${guide.kb_entry_id}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'From worn to reworked' }).waitFor({ timeout: 90_000 });
    await page.locator('img[alt="AI concept of the finished garment"]').waitFor({ timeout: 90_000 })
      .catch(() => notes.push('guide: the Concept image did not appear within 90 s (captured anyway)'));
    await shoot(page, 'guide', 'Guide', 'steps with the Concept image');
  });

  await step('closet', async () => {
    // The closet cuts out pieces saved as plain photos and saves the cut-out: blocked here, so a screenshot
    // run never changes the demo account's pieces.
    await page.route('**/api/closet', (route) => {
      const body = route.request().postDataJSON() as { action?: string } | null;
      return body?.action === 'set_cutout' ? route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"screenshot_run"}' }) : route.continue();
    });
    await page.goto(`${base}/closet`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Your closet' }).waitFor({ timeout: 60_000 });
    const room = page.getByTestId('closet-room');
    await room.locator('button[aria-haspopup="dialog"]').first().waitFor({ timeout: 60_000 });
    // Let the in-browser cut-out attempt finish (its status line goes away) so the room is settled.
    await page.getByText(/out of their backgrounds/).waitFor({ state: 'hidden', timeout: 120_000 })
      .catch(() => notes.push('closet: the cut-out status was still showing after 2 min (captured anyway)'));
    await shoot(page, 'closet', 'Closet', 'your pieces: the room overview', { scrollTo: '[data-testid="closet-room"]' });
    const piece = room.locator('button[aria-haspopup="dialog"]').first();
    await piece.click({ timeout: 10_000 }).catch(async () => {
      // Something overlaps it on a narrow screen: open it the keyboard way instead.
      await piece.focus();
      await page.keyboard.press('Enter');
    });
    await page.getByRole('dialog').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(700); // the camera move
    await shoot(page, 'closet-open', 'Closet', 'one piece zoomed in beside its details', { scrollTo: '[role="dialog"]' });
    await page.keyboard.press('Escape');
    await page.unroute('**/api/closet');
    // AI concepts: square cards in Tops / Bottoms / Accessories (read-only; no AI calls).
    await page.getByRole('button', { name: 'AI concepts' }).click();
    await page.getByRole('heading', { level: 2, name: /^Tops/ }).waitFor({ timeout: 60_000 });
    await shoot(page, 'closet-concepts', 'Closet', 'AI concepts: every Concept image, by section');
  });

  await step('looks', async () => {
    // One real "Style me" the first time (approved); later runs replay that answer, no AI call.
    await page.route('**/api/outfits', async (route) => {
      const body = route.request().postDataJSON() as { action?: string } | null;
      if (body?.action !== 'style') return route.continue();
      if (existsSync(LOOKS_ANSWER)) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: readFileSync(LOOKS_ANSWER, 'utf8') });
      }
      const res = await route.fetch();
      const text = await res.text();
      if (res.ok()) {
        writeFileSync(LOOKS_ANSWER, text);
        notes.push('looks: made one real "Style me" and kept its answer for later runs');
      }
      return route.fulfill({ response: res, body: text });
    });
    await page.goto(`${base}/looks`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Style me' }).waitFor({ timeout: 60_000 });
    await settle(page);
    await page.locator('form button[type="submit"]').first().click();
    await page.locator('section[aria-label="Your looks"]').waitFor({ timeout: 90_000 });
    await shoot(page, 'looks', 'Looks', '"Style me" Looks on the drawn model');
    await page.unroute('**/api/outfits');
  });

  await step('profile', async () => {
    await page.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Account' }).waitFor({ timeout: 60_000 });
    await shoot(page, 'profile', 'Profile', 'account, password, subscription, danger zone (demo)');
  });

  await page.close();
}

async function guestScreens(ctx: BrowserContext, base: string) {
  const page = await ctx.newPage();
  for (const [name, path, heading, state] of [
    ['login', '/login', null, 'log in form'],
    ['signup', '/signup', null, 'sign-up form'],
    ['forgot-password', '/forgot-password', null, 'reset link form'],
    ['profile-guest', '/profile', 'Your account', 'guest card'],
  ] as const) {
    await step(name, async () => {
      await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
      if (heading) await page.getByRole('heading', { name: heading }).waitFor({ timeout: 60_000 });
      else await page.locator('form').first().waitFor({ timeout: 60_000 });
      await shoot(page, name, name === 'profile-guest' ? 'Profile' : name.replace('-', ' ').replace(/^./, (c) => c.toUpperCase()), `${state} (guest)`);
    });
  }
  await ctx.storageState({ path: GUEST_STATE });
  await page.close();
}

// ------------------------------------------------------------------ contact sheet
function contactSheet() {
  const cards = shots.map((s) => `    <figure>
      <a href="${s.file}"><img src="${s.file}" alt="${s.screen}: ${s.state}" loading="lazy"></a>
      <figcaption><strong>${s.file.replace('.png', '')}</strong><span>${s.screen} · ${s.state}</span><a href="${s.file.replace('.png', '-full.png')}">whole page</a></figcaption>
    </figure>`).join('\n');
  const skippedHtml = skipped.length
    ? `<h2>Skipped</h2><ul>${skipped.map((s) => `<li><strong>${s.screen}</strong>: ${s.reason.replace(/</g, '&lt;')}</li>`).join('')}</ul>` : '';
  writeFileSync(join(OUT, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>REVIVO mobile screens</title>
<style>
  :root { color-scheme: light; --ink: #1d1b18; --muted: #6b665e; --line: #e4dfd6; --bg: #f7f4ee; }
  body { margin: 0; padding: 24px 16px 48px; font: 15px/1.45 system-ui, sans-serif; color: var(--ink); background: var(--bg); }
  h1 { font-size: 22px; margin: 0 0 4px; } p.meta { color: var(--muted); margin: 0 0 24px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 20px; }
  figure { margin: 0; background: #fff; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  figure img { display: block; width: 100%; aspect-ratio: 390 / 844; object-fit: cover; object-position: top; background: #eee; }
  figcaption { padding: 10px 12px 12px; display: grid; gap: 2px; font-size: 13px; }
  figcaption span { color: var(--muted); } figcaption a { color: inherit; font-size: 12px; }
  h2 { font-size: 16px; margin: 32px 0 8px; }
</style>
</head>
<body>
<h1>REVIVO mobile screens</h1>
<p class="meta">390 × 844 at 3×, light, reduced motion · ${shots.length} screens · click a shot for full size</p>
<div class="grid">
${cards}
</div>
${skippedHtml}
</body>
</html>
`);
}

// ------------------------------------------------------------------ main
async function main() {
  if (!DEMO_KEY || !DEMO_USER_ID) throw new Error('DEMO_KEY and DEMO_USER_ID must be set in .env.');
  mkdirSync(OUT, { recursive: true });
  mkdirSync(CACHE, { recursive: true });

  const before = await demoData();
  if (!before.scans || !before.garments) {
    throw new Error(`The demo account has ${before.scans} scans and ${before.garments} closet pieces. Seed it first (npm run seed:demo -- --photos <folder>); this script does not create data.`);
  }

  const server = await devServer();
  const browser = await chromium.launch();
  try {
    const demo = await phoneContext(browser);
    await demoScreens(demo, server.base, before.guide);
    await demo.close();

    const guest = await phoneContext(browser, existsSync(GUEST_STATE) ? { storageState: GUEST_STATE } : {});
    if (!existsSync(GUEST_STATE)) notes.push('guest screens: started one guest session (kept in .cache/screens/ and reused next time)');
    await guestScreens(guest, server.base);
    await guest.close();
  } finally {
    await browser.close();
    server.stop();
  }

  contactSheet();
  const after = await demoData();
  const newAi = after.aiOutputs - before.aiOutputs;
  if (newAi) notes.push(`demo account: ${newAi} new AI output(s) were stored during this run`);

  log('\n| File | Screen | State |\n|---|---|---|');
  for (const s of shots) log(`| ${s.file} | ${s.screen} | ${s.state} |`);
  if (skipped.length) {
    log('\nSkipped:');
    for (const s of skipped) log(`- ${s.screen}: ${s.reason}`);
  }
  if (notes.length) {
    log('\nNotes:');
    for (const n of notes) log(`- ${n}`);
  }
  log(`\n${shots.length} screens (x2 files) in docs/screenshots/mobile/, contact sheet: docs/screenshots/mobile/index.html`);
}

main().catch((e) => {
  console.error(safe(e instanceof Error ? e.message : 'failed'));
  process.exit(1);
});
