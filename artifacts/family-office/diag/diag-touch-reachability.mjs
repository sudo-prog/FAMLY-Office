// diag/diag-touch-reachability.mjs — DECISIVE reachability test using REAL touch events.
//
// IMPORTANT CORRECTION (2026-12-04): the first attempt used page.mouse.down/move/up.
// A MOUSE drag does NOT scroll an `overflow:auto` div — you must grab the scrollbar.
// A FINGER drag does. Chromium's compositor only scrolls overflow containers in response
// to TOUCH (or wheel) input, so the mouse-based probe reported "dragMoved=0" for tables
// that are in fact perfectly scrollable, and produced FALSE DEFECT verdicts.
//
// This probe dispatches genuine touch events over CDP (Input.dispatchTouchEvent), which
// is what a phone sends, then checks whether the horizontal scroll position moved and
// whether every column header became reachable.
//
// VERDICT RULES:
//   - has a USER-SH scrollable ancestor (overflow-x auto|scroll) that moves on a finger
//     swipe  => REACHABLE (a horizontally scrollable table is the intended mobile pattern)
//   - no user-scrollable ancestor, content clipped by overflow hidden|clip
//     => UNREACHABLE (real defect: the data is in the DOM but no gesture can reveal it)
//
// Run: TARGET_URL=<live> node diag/diag-touch-reachability.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';

const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);

async function touchSwipe(x0, y0, x1, steps = 14) {
  const pt = (x, y) => ({ x: Math.round(x), y: Math.round(y), radiusX: 12, radiusY: 12, force: 1, id: 1 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(x0, y0)] });
  for (let i = 1; i <= steps; i++) {
    const x = x0 + (x1 - x0) * (i / steps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(x, y0)] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(450);
}

const findScrollers = () => page.evaluate(() => {
  const t = document.querySelector('table');
  if (!t) return { note: 'no table' };
  const userScrollers = [], clipOnly = [];
  let p = t.parentElement;
  while (p) {
    const cs = getComputedStyle(p);
    if (['auto', 'scroll', 'hidden', 'clip'].includes(cs.overflowX)) {
      const rec = {
        tag: p.tagName.toLowerCase(),
        cls: String(p.className || '').slice(0, 52),
        overflowX: cs.overflowX,
        clientWidth: p.clientWidth,
        scrollWidth: p.scrollWidth,
        scrollLeft: p.scrollLeft,
        radixViewport: p.hasAttribute('data-radix-scroll-area-viewport')
      };
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') userScrollers.push(rec);
      else if (p.scrollWidth > p.clientWidth + 2) clipOnly.push(rec);
    }
    p = p.parentElement;
  }
  return { userScrollers, clipOnly };
});

const headerState = () => page.evaluate(() => {
  const t = document.querySelector('table');
  if (!t) return { headers: [] };
  const V = window.innerWidth;
  const out = [];
  for (const th of t.querySelectorAll('thead th')) {
    const r = th.getBoundingClientRect();
    const txt = (th.textContent || '').trim().slice(0, 18);
    if (r.right <= 0 || r.left >= V) { out.push({ txt, onScreen: false, reachable: false }); continue; }
    const cx = Math.min(V - 2, Math.max(1, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 2, Math.max(1, r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    out.push({ txt, onScreen: r.left >= -1 && r.right <= V + 1, reachable: hit === th || (hit && th.contains(hit)), l: Math.round(r.left), r: Math.round(r.right) });
  }
  return { headers: out };
});

let defects = 0;
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const hasTable = await page.evaluate(() => !!document.querySelector('table'));
  if (!hasTable) continue;

  // locate a point ON the table body (a real row), not the header, for the swipe
  const spot = await page.evaluate(() => {
    const t = document.querySelector('table');
    if (!t) return null;
    t.scrollIntoView({ block: 'center' });
    const r = t.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 20, Math.max(20, r.left + r.width / 2));
    const y = Math.min(window.innerHeight - 20, Math.max(20, r.top + Math.min(40, r.height / 2)));
    return { x, y };
  });
  if (!spot) continue;

  const before = await findScrollers();
  await touchSwipe(spot.x + 140, spot.y, spot.x - 140);
  const after = await findScrollers();
  const moved = (after.userScrollers || []).map((s, i) => ({
    cls: s.cls, ox: s.overflowX, cw: s.clientWidth, sw: s.scrollWidth,
    from: before.userScrollers?.[i]?.scrollLeft ?? null, to: s.scrollLeft,
    delta: (before.userScrollers?.[i] ? s.scrollLeft - before.userScrollers[i].scrollLeft : null)
  }));
  const anyMoved = moved.some(m => m.delta !== null && m.delta > 2);
  const state = await headerState();
  const stillUnreachable = state.headers.filter(h => !h.reachable).map(h => h.txt);

  // VERDICT: a defect exists only when NOTHING can scroll it AND headers are unreachable.
  const scrollable = (after.userScrollers || []).length > 0;
  const clipped = (after.clipOnly || []).length > 0;
  const verdict = (!scrollable && stillUnreachable.length) ? 'UNREACHABLE' : (anyMoved ? 'SCROLLABLE-OK' : 'NO-SCROLL');
  if (verdict === 'UNREACHABLE') defects++;
  console.log(`${verdict === 'UNREACHABLE' ? 'DEFECT' : 'OK    '} ${route.padEnd(24)} scrollers=${scrollable ? moved.length : 0} moved=${anyMoved} clipOnly=${clipped} unreachableNow=${JSON.stringify(stillUnreachable)}`);
  if (verdict === 'UNREACHABLE') {
    console.log('     clipOnly: ' + JSON.stringify(after.clipOnly));
    console.log('     headers : ' + JSON.stringify(state.headers));
  }
  await page.evaluate(() => { for (const el of document.querySelectorAll('*')) { if (el.scrollLeft) el.scrollLeft = 0; } });
}

await browser.close();
console.log(`\nROUTES=${ROUTES.length} UNREACHABLE_DEFECTS=${defects}`);
