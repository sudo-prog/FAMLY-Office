// diag/diag-real-drag-reachability.mjs — DECISIVE reachability test.
//
// The earlier probes scrolled programmatically (element.scrollLeft = 99999). That is NOT
// what a finger does, and it proves nothing: an `overflow-x: hidden` container CAN be
// scrolled programmatically while being UNSCROLLABLE by a user.
//
// This probe performs a REAL horizontal touch drag (Playwright mouse down/move/up, which
// Chromium turns into pointer+touch events) over each table's horizontal scroller and
// checks:
//   1. did scrollLeft actually move?  (if not => the user cannot reach the content)
//   2. after scrolling to the end, is EVERY column header visible AND hit-testable
//      (document.elementFromPoint resolves to the th or its text)?
//
// A table column that is clipped and cannot be dragged into view is a REAL defect:
// the data is present in the DOM but unreachable on a phone.
//
// Run: TARGET_URL=<live> node diag/diag-real-drag-reachability.mjs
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

// Find the nearest ancestor of `el` that can scroll horizontally, and report EVERY
// overflow-x ancestor with its computed overflow + scroll metrics.
const SCROLL_CHAIN = (sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return { note: 'no element' };
  const chain = [];
  let p = el.parentElement;
  while (p && chain.length < 10) {
    const cs = getComputedStyle(p);
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden' || cs.overflowX === 'clip') {
      chain.push({
        tag: p.tagName.toLowerCase(),
        cls: String(p.className || '').slice(0, 52),
        overflowX: cs.overflowX,
        clientWidth: p.clientWidth,
        scrollWidth: p.scrollWidth,
        scrollableByUser: cs.overflowX === 'auto' || cs.overflowX === 'scroll',
        radixViewport: p.hasAttribute('data-radix-scroll-area-viewport'),
        radixInner: p.hasAttribute('data-radix-scroll-area-viewport')
      });
    }
    p = p.parentElement;
  }
  return chain;
}, sel);

const drag = async (sel) => {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + Math.min(180, r.width / 2), y: r.top + Math.min(30, r.height / 2) };
  }, sel);
  if (!box) return null;
  const before = await page.evaluate((sel) => {
    // find the innermost user-scrollable ancestor
    let p = document.querySelector(sel).parentElement, best = null;
    while (p) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth) { best = p; break; }
      p = p.parentElement;
    }
    return best ? { scrollLeft: best.scrollLeft, cls: String(best.className || '').slice(0, 40), max: best.scrollWidth - best.clientWidth } : { scrollLeft: null, cls: 'NONE', max: 0 };
  }, sel);
  // real finger swipe: right-to-left across the table
  await page.mouse.move(box.x + 150, box.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 150 - i * 20, box.y, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const after = await page.evaluate((sel) => {
    let p = document.querySelector(sel).parentElement, best = null;
    while (p) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth) { best = p; break; }
      p = p.parentElement;
    }
    return best ? { scrollLeft: best.scrollLeft } : { scrollLeft: null };
  }, sel);
  return { before, after, moved: after.scrollLeft !== null && before.scrollLeft !== null ? after.scrollLeft - before.scrollLeft : null };
};

const HEADER_REACH = (sel) => page.evaluate((sel) => {
  const table = document.querySelector(sel);
  if (!table) return { note: 'no table' };
  const V = window.innerWidth;
  const ths = [...table.querySelectorAll('thead th')];
  const res = [];
  for (const th of ths) {
    const r = th.getBoundingClientRect();
    const txt = (th.textContent || '').trim().slice(0, 18);
    if (r.right <= 0 || r.left >= V) { res.push({ txt, visible: false, reason: 'offscreen', l: Math.round(r.left), r: Math.round(r.right) }); continue; }
    const cx = Math.min(V - 2, Math.max(1, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 2, Math.max(1, r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    const reachable = hit === th || (hit && th.contains(hit));
    res.push({ txt, visible: r.left >= -1 && r.right <= V + 1, reachable, hitTag: hit ? hit.tagName.toLowerCase() : null, l: Math.round(r.left), r: Math.round(r.right) });
  }
  return { headers: res, unreachable: res.filter(h => !h.reachable).map(h => h.txt) };
}, sel);

for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const tableSel = 'table';
  const hasTable = await page.evaluate(() => !!document.querySelector('table'));
  if (!hasTable) continue;
  const chain = await SCROLL_CHAIN(tableSel);
  const d = await drag(tableSel);
  const reach = await HEADER_REACH(tableSel);
  const userScrollers = (chain || []).filter(c => c.scrollableByUser && c.scrollWidth > c.clientWidth + 2);
  const clipOnly = (chain || []).filter(c => !c.scrollableByUser && c.scrollWidth > c.clientWidth + 2);
  const verdict = (reach.unreachable && reach.unreachable.length) ? 'UNREACHABLE' : 'ok';
  console.log(`${verdict === 'ok' ? 'OK  ' : 'DEFECT'} ${route}  dragMoved=${d ? d.moved : 'n/a'}  userScrollers=${JSON.stringify(userScrollers.map(c => ({ c: c.cls, ox: c.overflowX, cw: c.clientWidth, sw: c.scrollWidth })))}  clipOnly=${JSON.stringify(clipOnly.map(c => ({ c: c.cls, ox: c.overflowX, cw: c.clientWidth, sw: c.scrollWidth })))}`);
  if (verdict !== 'ok') {
    console.log('     unreachableHeaders: ' + JSON.stringify(reach.unreachable));
    for (const h of reach.headers) console.log('       ' + JSON.stringify(h));
  }
  // reset scroll for the next route
  await page.evaluate(() => { for (const el of document.querySelectorAll('*')) { if (el.scrollLeft) el.scrollLeft = 0; } });
}

await browser.close();
