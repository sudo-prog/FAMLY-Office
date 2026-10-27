// diag/exit-pathology.mjs — classifies every element whose rect.right > 390 into REAL defect vs
// acceptable pattern, across all 27 routes, using BOTH geometric tests the app itself relies on:
//   TEST-A (geometric): the element is inside a horizontally SCROLLABLE ancestor (scrollWidth >
//     clientWidth) -> its overflow is reachable by scrolling = intentional, not a defect.
//   TEST-B (paint/decoration): the element is clipped by an `overflow-hidden` ancestor AND is not
//     itself interactive -> a decorative paint (ping ring, glow) that is intentionally clipped.
//   TEST-C (reachability): `document.elementFromPoint` at the far edge returns the element or a
//     descendant -> a finger actually lands on it = it IS a reachable control.
// Anything failing all three is a GENUINE overflow defect.
// Run: TARGET_URL=<live> node diag/exit-pathology.mjs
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
const INTERACTIVE = 'button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item],summary,label:has(input)';

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const up = await ctx.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await up.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await up.waitForTimeout(170); }
await up.waitForTimeout(700);
await ctx.storageState({ path: 'diag/state.json' });
await up.close();

const MEASURE = (INTERACTIVE) => {
  const VW = 390, out = [];
  const walk = (el) => {
    if (el.closest('svg')) return;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const hidden = cs.display === 'none' || cs.visibility === 'hidden';
    if (!hidden && r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > VW + 1) {
      // TEST-A: is any ancestor horizontally scrollable (genuinely scrollable)?
      let q = el.parentElement, scrollable = false, scroller = null;
      while (q && q !== document.documentElement) {
        if (q.scrollWidth > q.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(q).overflowX)) { scrollable = true; scroller = (q.getAttribute('class') || '').slice(0, 40); break; }
        q = q.parentElement;
      }
      // TEST-B: clipped by an overflow-hidden/clip ancestor?
      let c = el.parentElement, clipped = false;
      while (c && c !== document.documentElement) {
        const cc = getComputedStyle(c);
        if (cc.overflow === 'hidden' || cc.overflowX === 'hidden' || cc.overflowX === 'clip') { clipped = true; break; }
        c = c.parentElement;
      }
      // TEST-C: reachability at the far edge
      const y = Math.min(Math.max(Math.round(r.top + r.height / 2), 0), window.innerHeight - 1);
      let reachable = false, hitTag = null;
      for (let x = Math.round(r.right); x >= VW - 2 && x > VW - 20; x--) {
        const hit = document.elementFromPoint(x, y);
        if (hit) { hitTag = hit.tagName.toLowerCase(); reachable = el === hit || el.contains(hit); }
        if (reachable) break;
      }
      const isInteractive = el.matches(INTERACTIVE) || typeof el.onclick === 'function';
      const verdict = scrollable ? 'SCROLLABLE' : (clipped && !isInteractive ? 'CLIPPED_DECOR' : (reachable ? 'REACHABLE' : 'GENUINE'));
      out.push({ tag: el.tagName.toLowerCase(), cls: (el.getAttribute('class') || '').slice(0, 55), l: Math.round(r.left), r: Math.round(r.right), txt: (el.textContent || '').trim().slice(0, 20), isInteractive, scrollable, clipped, reachable, hitTag, verdict });
    }
    for (const ch of el.children) walk(ch);
  };
  walk(document.body);
  return out;
};

let genuine = [];
for (const route of ROUTES) {
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'diag/state.json' });
  const page = await c.newPage();
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch (e) {}
  await page.waitForTimeout(2000);
  const res = await page.evaluate(MEASURE, INTERACTIVE);
  const tally = {};
  res.forEach(x => { tally[x.verdict] = (tally[x.verdict] || 0) + 1; });
  console.log(route.padEnd(24) + JSON.stringify(tally));
  res.filter(x => x.verdict === 'GENUINE').forEach(x => { genuine.push(route + ' ' + x.tag + ' ' + x.l + '->' + x.r + ' "' + x.txt + '" cls="' + x.cls + '" interactive=' + x.isInteractive + ' hit=' + x.hitTag); });
  await c.close();
}
await browser.close();
console.log('\n=== GENUINE OVERFLOW DEFECTS (' + genuine.length + ') ===');
genuine.forEach(g => console.log('  ' + g));
console.log('EXIT_PATHOLOGY_DONE');
