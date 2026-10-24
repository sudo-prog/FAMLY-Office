// probe-clipped-interactive.mjs — REUSABLE nightly-sweep probe.
// Finds INTERACTIVE elements (buttons/chips/inputs/links) VISUALLY CLIPPED by a
// NON-scrollable ancestor at 390x844, on every route. Tables inside overflow-x-auto
// wrappers are exempt (they scroll by design).
// WHY IT EXISTS: a navigate-only gate reads docOverflow, which stays 0 when the page's
// own `overflow-x-hidden` scroll container swallows the overflow — so a header whose
// buttons run off-screen can report PASS. Found the 2026-10-25 /vault header defect
// (Add Document button clipped 12px, filter chips 108px) while gate-tapscan read PASS 27/27.
// Run: TARGET_URL=https://family-office-superpowerstudio.vercel.app node probe-clipped-interactive.mjs
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(170); }
await page.waitForTimeout(700);
const SEL = 'button, a[href], [role="button"], [role="tab"], input:not([type="hidden"]), select, textarea';
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1500);
  const res = await page.evaluate((sel) => {
    const W = window.innerWidth;
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
      if (r.right <= W + 1 && r.left >= -1) continue; // fully visible
      // is it inside a horizontally scrollable ancestor? (tables)
      let a = el.parentElement, scroll = false;
      while (a) { const ac = getComputedStyle(a); if (ac.overflowX === 'auto' || ac.overflowX === 'scroll') { scroll = true; break; } a = a.parentElement; }
      if (scroll) continue;
      // is it clipped by a hidden-overflow ancestor within the viewport?
      let b = el.parentElement, clippedBy = null;
      while (b) {
        const bc = getComputedStyle(b);
        if (bc.overflowX === 'hidden' || bc.overflowX === 'clip' || bc.overflow === 'hidden') {
          const br = b.getBoundingClientRect();
          if (br.right <= W + 1 && br.left >= -1) { clippedBy = { tag: b.tagName.toLowerCase(), cls: (b.className || '').toString().slice(0, 40), l: Math.round(br.left), r: Math.round(br.right) }; break; }
        }
        b = b.parentElement;
      }
      out.push({ tag: el.tagName.toLowerCase(), l: Math.round(r.left), r: Math.round(r.right), txt: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 22), cls: (el.className || '').toString().slice(0, 40), clippedBy });
    }
    return out.slice(0, 10);
  }, SEL);
  if (res.length) {
    console.log('CLIPPED ' + route);
    res.forEach(o => console.log('   ' + o.tag + ' ' + o.l + '->' + o.r + ' "' + o.txt + '" ' + o.cls + '  clippedBy=' + (o.clippedBy ? o.clippedBy.tag + ' ' + o.clippedBy.l + '->' + o.clippedBy.r + ' ' + o.clippedBy.cls : 'none')));
  }
}
await browser.close();
