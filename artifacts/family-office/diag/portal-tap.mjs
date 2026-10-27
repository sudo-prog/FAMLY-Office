// diag-portal-tap.mjs — independent probe for the ONE defect class both canonical gates are
// structurally blind to: Radix portals (Select/Dropdown/ContextMenu/Popover) and tabs/options that
// only exist AFTER a trigger is clicked. gate-tapscan/gate-deep only open the sidebar drawer and
// the AI panel, so a 32px SelectItem inside a dropdown is invisible to them.
// It clicks every [aria-haspopup] / [role=tab] / [data-state=closed] trigger FIRST, then measures.
// Run: TARGET_URL=<live> node diag-portal-tap.mjs
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const ROUTES = [
  '/', '/assets', '/transactions', '/vault', '/entities', '/entities/1',
  '/report', '/projections', '/home-office', '/research', '/tax-report',
  '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications',
  '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks',
  '/research/watchlist', '/assets/prices', '/estate', '/white-label',
  '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'
];
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const up = await ctx.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await up.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await up.waitForTimeout(170); }
await up.waitForTimeout(700);
await ctx.storageState({ path: 'diag/state.json' });
await up.close();

const SEL = 'button,a,[role=button],[role=tab],[role=option],[role=switch],[role=menuitem],input,select,textarea,[cmdk-item],summary,label:has(input)';

// Measures the SAME leaf-most-interactive rule as gate-deep, but on the OPEN state.
const scan = (page) => page.evaluate((sel) => {
  const taps = [];
  for (const el of document.querySelectorAll('*')) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 50 || r.bottom < -50) continue;
    const lbl = el.tagName === 'LABEL' ? el : (el.closest('label:has(input)') || null);
    const lr = lbl ? lbl.getBoundingClientRect() : null;
    const hit = lr && lr.width > r.width ? lr : r;
    if (el.tagName !== 'LABEL' && lbl) continue;
    const hasHandler = typeof el.onclick === 'function';
    if (!(el.matches(sel) || hasHandler)) continue;
    if (!el.matches(sel) && !!el.closest(sel)) continue;
    const childInteractive = [...el.children].some(c => (c.matches(sel) || typeof c.onclick === 'function') && !c.closest('svg'));
    if (childInteractive && el.tagName !== 'LABEL') continue;
    taps.push({ tag: el.tagName.toLowerCase(), txt: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 20), w: Math.round(hit.width), h: Math.round(hit.height) });
  }
  const small = taps.filter(t => t.w < 40 || t.h < 40);
  return { total: taps.length, small };
}, SEL);

for (const route of ROUTES) {
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'diag/state.json' });
  const page = await c.newPage();
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch (e) {}
  await page.waitForTimeout(2000);

  // Open EVERY popup trigger before measuring.
  const opened = await page.evaluate(() => {
    const trig = [...document.querySelectorAll('[aria-haspopup],[role=tab],[data-state="closed"],select')].filter(el => {
      const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0;
    });
    trig.forEach(el => { try { el.click(); } catch {} });
    return trig.length;
  }).catch(() => 0);
  await page.waitForTimeout(700);

  const res = await scan(page);
  if (res.small.length) {
    console.log('PORTAL_SMALL ' + route + '  (triggers opened=' + opened + ', measured=' + res.total + ')');
    res.small.forEach(t => console.log('   ' + t.tag + ' ' + t.w + 'x' + t.h + ' "' + t.txt + '"'));
  }
  await c.close();
}
await browser.close();
console.log('PORTAL_PROBE_DONE');
