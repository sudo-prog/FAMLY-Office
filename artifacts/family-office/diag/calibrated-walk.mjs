// diag/calibrated-walk.mjs — the CORRECTED overflow walk, applied to all 27 routes.
// Fixes the three defects in the canonical inScroll():
//   1. the ancestor walk climbs to <body>; src/index.css sets `html,body{overflow-x:clip}` so
//      EVERY element is exempt (measured: 80/89 overflowing elements on / are hidden) —
//      stop at body/documentElement instead.
//   2. `overflow-x:hidden` on a NON-ROOT ancestor is exempted; only auto|scroll may exempt
//      (hidden/clip hides overflow rather than fixing it).
//   3. no visibility check — a `visibility:hidden` closed drawer (translate-x-full) reports
//      its off-canvas children as overflow. Skip display:none/visibility:hidden/pointer-events:none.
// Run: TARGET_URL=<live> node diag/calibrated-walk.mjs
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

const MEASURE = () => {
  const VW = 390, out = [];
  const walk = (el) => {
    if (el.closest('svg')) return; // chart glyphs inherit cursor:pointer + are not layout
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const hidden = cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none';
    if (!hidden && r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > VW + 1) {
      let q = el.parentElement, exempt = false;
      while (q && q !== document.body && q !== document.documentElement) {
        const qc = getComputedStyle(q);
        if ((qc.overflowX === 'auto' || qc.overflowX === 'scroll') && q.getBoundingClientRect().width <= VW + 1) { exempt = true; break; }
        q = q.parentElement;
      }
      if (!exempt) out.push({ tag: el.tagName.toLowerCase(), cls: (el.getAttribute('class') || '').slice(0, 55), l: Math.round(r.left), r: Math.round(r.right), txt: (el.textContent || '').trim().slice(0, 24) });
    }
    for (const c of el.children) walk(c);
  };
  walk(document.body);
  return out;
};

let total = 0;
for (const route of ROUTES) {
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'diag/state.json' });
  const page = await c.newPage();
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch (e) {}
  await page.waitForTimeout(2000);
  const res = await page.evaluate(MEASURE);
  if (res.length) {
    total += res.length;
    console.log('=== ' + route + ' (' + res.length + ') ===');
    res.forEach(x => console.log('   <' + x.tag + '> ' + x.l + '->' + x.r + ' "' + x.txt + '" cls="' + x.cls + '"'));
  }
  await c.close();
}
await browser.close();
console.log('CALIBRATED_WALK_DONE genuineOverflow=' + total);
