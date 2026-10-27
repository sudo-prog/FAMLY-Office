// diag-vacuous-overflow.mjs — PROVES whether the canonical overflow gate is VACUOUS.
// The gate's inScroll() climbs parentElement all the way to <body>. Because
// src/index.css:551 sets `html, body { overflow-x: clip }`, EVERY element in the document
// matches the "inside a clipped ancestor" exemption -> 636/647 elements excluded -> realOff
// is pinned to ~0 and proves nothing (the skill's documented "vacuous gate" pitfall).
// Fix: stop the ancestor walk at document.body/documentElement and exempt ONLY auto|scroll.
// Run: TARGET_URL=<live> node diag-vacuous-overflow.mjs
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

// Everything runs inside the page. OLD mirrors the canonical gate verbatim; NEW is the
// calibrated walk (stop at body/html, exempt only auto|scroll).
const MEASURE = () => {
  const VW = 390;
  const oldWalk = (el) => {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > VW + 1)) return null;
    let p = el.parentElement;
    while (p) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().width <= VW + 1) return null;
      p = p.parentElement;
    }
    return { tag: el.tagName.toLowerCase(), cls: (el.getAttribute('class') || '').slice(0, 50), right: Math.round(r.right) };
  };
  const newWalk = (el) => {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > VW + 1)) return null;
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.getBoundingClientRect().width <= VW + 1) return null;
      p = p.parentElement;
    }
    return { tag: el.tagName.toLowerCase(), cls: (el.getAttribute('class') || '').slice(0, 50), right: Math.round(r.right) };
  };
  const collect = (w) => { const out = []; const rec = (el) => { const r = w(el); if (r) out.push(r); for (const c of el.children) rec(c); }; rec(document.body); return out; };
  return { old: collect(oldWalk), neu: collect(newWalk) };
};

for (const route of ROUTES) {
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'diag/state.json' });
  const page = await c.newPage();
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch (e) {}
  await page.waitForTimeout(2000);
  const res = await page.evaluate(MEASURE);
  if (res.old.length !== res.neu.length) {
    console.log('DIFF ' + route.padEnd(22) + ' old(realOff)=' + res.old.length + '  calibrated=' + res.neu.length);
    res.neu.slice(0, 8).forEach(x => console.log('    calibrated-flags: ' + x.tag + ' right=' + x.right + 'px "' + x.cls + '"'));
  }
  await c.close();
}
await browser.close();
console.log('VACUOUS_PROBE_DONE');
