// diag/diag-unreachable-content.mjs — FULL-APP sweep for the defect class the binding
// gates structurally CANNOT see:
//
//   A) UNREACHABLE CONTENT — a container whose computed overflow-x is `hidden` or `clip`
//      and whose scrollWidth > clientWidth + 2. Such a container CLIPS content that it
//      cannot scroll to => the clipped content (table columns, chart labels) is invisible
//      AND unreachable on a phone. The Radix <ScrollArea> viewport is the usual culprit:
//      it renders an inner div with `display:table; min-width:100%`, which shrink-wraps to
//      the widest child, so a `min-w-[640px]` table blows the viewport out to 716px and the
//      viewport (overflow-x:hidden) clips the right-hand columns. gate-tapscan/gate-deep
//      EXEMPT anything inside an overflow-x ancestor, so they read PASS 27/27 while the
//      last two columns of /admin/audit-log are unreachable.
//
//   B) CLIPPED SVG TEXT — a <text> inside a recharts <svg> whose box falls outside the
//      svg's own box while the svg has overflow:hidden => the label is never painted.
//      The gates skip `el.closest('svg')` (Recharts <rect>/<path> false positives), so a
//      clipped ReferenceLine label also reads PASS.
//
// For each finding report: the clipping container, how many px are hidden, and whether any
// INTERACTIVE descendant is cut off (T-1 severity) or it is content-only.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-unreachable-content.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = Number(process.env.VW || 390);
const VH = Number(process.env.VH || (VW === 320 ? 568 : 844));
const PIN = process.env.PIN || '123456';

const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();

const SCAN = () => page.evaluate((vw) => {
  const out = { clipContainers: [], clippedSvgText: [], interactiveCutOff: [] };
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; };

  // ---- A) containers that CLIP overflow they cannot scroll ----
  for (const el of document.querySelectorAll('div,section,main,aside,header,footer,ul,ol')) {
    const cs = getComputedStyle(el);
    if (cs.overflowX !== 'hidden' && cs.overflowX !== 'clip') continue;
    if (el.clientWidth <= 0 || el.clientHeight <= 0) continue;
    const hidden = el.scrollWidth - el.clientWidth;
    if (hidden <= 2) continue;
    const r = el.getBoundingClientRect();
    // the container itself must be on-screen for the clipping to matter
    if (r.right <= 0 || r.left >= vw) continue;
    const cr = box(el);
    const clippedKids = [];
    for (const kid of el.querySelectorAll('*')) {
      const kr = kid.getBoundingClientRect();
      if (kr.width === 0 && kr.height === 0) continue;
      if (kr.right > cr.r + 1) {
        const isInteractive = kid.matches('button,a[href],[role=button],[role=tab],[role=option],input,select,textarea,label:has(input)');
        clippedKids.push({ tag: kid.tagName.toLowerCase(), txt: (kid.getAttribute('aria-label') || kid.textContent || '').trim().slice(0, 24), l: Math.round(kr.left), r: Math.round(kr.right), interactive: isInteractive });
        if (isInteractive && clippedKids.filter(k => k.interactive).length <= 3) {
          out.interactiveCutOff.push({ containerCls: String(el.className || '').slice(0, 46), hiddenPx: hidden, el: clippedKids[clippedKids.length - 1] });
        }
      }
    }
    out.clipContainers.push({
      tag: el.tagName.toLowerCase(),
      cls: String(el.className || '').slice(0, 60),
      radixViewport: el.hasAttribute('data-radix-scroll-area-viewport'),
      radixInner: el.hasAttribute('data-radix-scroll-area-viewport') || /min-width:\s*100%/.test(cs.minWidth) && cs.display === 'table',
      clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, hiddenPx: hidden,
      box: cr,
      clippedInteractiveCount: clippedKids.filter(k => k.interactive).length,
      clippedSample: clippedKids.slice(0, 4)
    });
  }
  // dedupe: keep only the OUTERMOST clipping container of each chain
  out.clipContainers = out.clipContainers.filter(c => {
    const r = c.box;
    return !out.clipContainers.some(o => o !== c && o.box.l <= r.l && o.box.r >= r.r && o.hiddenPx >= c.hiddenPx && o.clippedInteractiveCount >= c.clippedInteractiveCount);
  });

  // ---- B) SVG text clipped by its own svg ----
  for (const svg of document.querySelectorAll('svg')) {
    const sr = svg.getBoundingClientRect();
    if (sr.width === 0 || sr.height === 0) continue;
    const svgCs = getComputedStyle(svg);
    if (svgCs.overflow !== 'hidden' && svgCs.overflowX !== 'hidden') continue;
    for (const t of svg.querySelectorAll('text')) {
      const tr = t.getBoundingClientRect();
      if (tr.width === 0 && tr.height === 0) continue;
      if (tr.right > sr.right + 0.5 || tr.left < sr.left - 0.5) {
        out.clippedSvgText.push({
          txt: (t.textContent || '').trim().slice(0, 20),
          textBox: { l: Math.round(tr.left), r: Math.round(tr.right), w: Math.round(tr.width) },
          svgBox: { l: Math.round(sr.left), r: Math.round(sr.right), w: Math.round(sr.width) },
          svgCls: String(svg.getAttribute('class') || '').slice(0, 40),
          overflowPx: Math.round(tr.right - sr.right)
        });
      }
    }
  }
  out.clippedSvgText = out.clippedSvgText.slice(0, 8);
  return out;
}, VW);

const results = {};
let flagged = 0;
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const r = await SCAN();
  results[route] = r;
  const n = r.clipContainers.length + r.clippedSvgText.length;
  if (n) {
    flagged++;
    console.log(`FLAG ${route}  clipContainers=${r.clipContainers.length} clippedSvgText=${r.clippedSvgText.length} interactiveCutOff=${r.interactiveCutOff.length}`);
    for (const c of r.clipContainers) console.log(`   CLIP <${c.tag}> "${c.cls}" client=${c.clientWidth} scroll=${c.scrollWidth} hidden=${c.hiddenPx}px radixViewport=${c.radixViewport} clippedInteractive=${c.clippedInteractiveCount} sample=${JSON.stringify(c.clippedSample.slice(0, 2))}`);
    for (const t of r.clippedSvgText) console.log(`   SVG-TEXT "${t.txt}" text=${t.textBox.l}->${t.textBox.r} svg=${t.svgBox.l}->${t.svgBox.r} overflow=${t.overflowPx}px svgCls=${t.svgCls}`);
    for (const i of r.interactiveCutOff.slice(0, 4)) console.log(`   INTERACTIVE-CUTOFF "${i.el.txt}" ${i.el.l}->${i.el.r} in "${i.containerCls}" hidden=${i.hiddenPx}px`);
  }
}
await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} FLAGGED=${flagged}`);
fs.writeFileSync(`verify-report-unreachable-${VW}.json`, JSON.stringify({ _target: BASE, _viewport: `${VW}x${VH}`, _routes: results }, null, 2));
