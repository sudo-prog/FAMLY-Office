// diag/diag-verify-two-candidates.mjs — EMPIRICAL triage of the two anomalies the
// 2026-11-30 surface probe flagged, which the binding gates (tapscan/deep) cannot see
// because they exempt SVG internals and elements inside an overflow-x ancestor.
//
//   CANDIDATE A — /admin/audit-log : a table wrapper measures 748px wide inside a
//     356px Radix ScrollArea viewport that has overflow-x:hidden. The intended
//     `overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0` wrapper may therefore never scroll
//     (its own clientWidth may already equal its scrollWidth) while the ScrollArea
//     viewport CLIPS the right-hand columns => the last columns are unreachable.
//     QUESTION: is the audit-log table's right edge actually unreachable at 390px?
//
//   CANDIDATE B — /projections/cash-flow : the AreaChart ReferenceLine label
//     `label={{ value: "Current", position: "right" }}` renders a <text> whose box is
//     357->393 while the <svg> surface is 33->357 with overflow:hidden => the label is
//     CLIPPED OUT of the chart and invisible.
//     QUESTION: is the "Current" label actually invisible (not painted / not hit)?
//
// METHOD: measure geometry, then HIT-TEST the claimed invisible region with
// document.elementFromPoint(). A clipped SVG text is not hit-testable at its own centre.
// Also dump whether the audit-log horizontal wrapper can actually scroll.
//
// Run: TARGET_URL=<live> node diag/diag-verify-two-candidates.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();

// ---------- CANDIDATE A : audit-log table reachability ----------
await page.goto(BASE + '/admin/audit-log', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const A = await page.evaluate(() => {
  const V = window.innerWidth;
  const out = { viewportW: V, docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  // find the horizontal-scroll wrapper by its signature class
  const wrap = document.querySelector('div.overflow-x-auto');
  const table = document.querySelector('table');
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; };
  if (wrap) {
    out.wrap = box(wrap);
    out.wrapScroll = { clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth, canScroll: wrap.scrollWidth > wrap.clientWidth };
    out.wrapOverflowX = getComputedStyle(wrap).overflowX;
  }
  if (table) {
    out.table = box(table);
    out.tableScroll = { clientWidth: table.clientWidth, scrollWidth: table.scrollWidth };
    const heads = [...table.querySelectorAll('thead th')].map(th => ({ txt: (th.textContent || '').trim().slice(0, 18), ...box(th) }));
    out.heads = heads;
    const offRight = heads.filter(h => h.r > V + 1);
    out.headsOffRight = offRight.map(h => h.txt);
    // is the right-most column hit-testable at the viewport edge?
    const last = heads[heads.length - 1];
    if (last) {
      const cx = Math.min(V - 3, last.r - 4);
      const cy = last.l + (last.r - last.l) / 2;
      const hit = document.elementFromPoint(cx, cy);
      out.lastColHit = { probeX: Math.round(cx), probeY: Math.round(cy), hitTag: hit ? hit.tagName.toLowerCase() : null, hitCls: hit ? String(hit.className || '').slice(0, 50) : null, hitTxt: hit ? (hit.textContent || '').trim().slice(0, 24) : null };
    }
    // can the wrapper be scrolled programmatically? (simulate a finger drag)
    if (wrap) {
      const before = wrap.scrollLeft;
      wrap.scrollLeft = 9999;
      const after = wrap.scrollLeft;
      out.wrapScrollAfterDrag = { before, after, moved: after > before };
      wrap.scrollLeft = before;
    }
  }
  // Radix ScrollArea viewport: does IT clip?
  const vp = document.querySelector('[data-radix-scroll-area-viewport]');
  if (vp) {
    out.scrollAreaViewport = { ...box(vp), overflowX: getComputedStyle(vp).overflowX, clientWidth: vp.clientWidth, scrollWidth: vp.scrollWidth };
  }
  const sa = document.querySelector('[data-radix-scroll-area-root]');
  if (sa) out.scrollAreaRoot = { ...box(sa) };
  return out;
});
console.log('=== CANDIDATE A : /admin/audit-log table reachability @390 ===');
console.log(JSON.stringify(A, null, 2));

// ---------- CANDIDATE B : cash-flow ReferenceLine label ----------
await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const B = await page.evaluate(() => {
  const out = {};
  const texts = [...document.querySelectorAll('svg.recharts-surface text')];
  const refLabels = texts.filter(t => /current/i.test(t.textContent || ''));
  out.surfaceCount = document.querySelectorAll('svg.recharts-surface').length;
  out.refLabelCount = refLabels.length;
  out.labels = refLabels.map(t => {
    const r = t.getBoundingClientRect();
    const svg = t.closest('svg');
    const sr = svg ? svg.getBoundingClientRect() : null;
    const svgCs = svg ? getComputedStyle(svg) : null;
    const cx = Math.min(window.innerWidth - 2, Math.max(0, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 2, Math.max(0, r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    return {
      txt: (t.textContent || '').trim(),
      textBox: { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) },
      svgBox: sr ? { l: Math.round(sr.left), r: Math.round(sr.right), w: Math.round(sr.width), h: Math.round(sr.height) } : null,
      svgOverflow: svgCs ? svgCs.overflow : null,
      svgViewBox: svg ? svg.getAttribute('viewBox') : null,
      // is the label box INSIDE the svg's visible box?
      clippedBySvg: sr ? (r.right > sr.right + 0.5 || r.left < sr.left - 0.5) : null,
      // hit-test the label's own centre: a CLIPPED svg text is NOT the hit target
      hitAtCentre: { x: Math.round(cx), y: Math.round(cy), tag: hit ? hit.tagName.toLowerCase() : null, isTheLabel: hit === t, txt: hit ? (hit.textContent || '').trim().slice(0, 16) : null }
    };
  });
  // all recharts labels that fall outside their svg (a general clip check)
  out.clippedLabels = [];
  for (const svg of document.querySelectorAll('svg.recharts-surface')) {
    const sr = svg.getBoundingClientRect();
    for (const t of svg.querySelectorAll('text')) {
      const r = t.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.right > sr.right + 0.5 || r.left < sr.left - 0.5) {
        out.clippedLabels.push({ txt: (t.textContent || '').trim().slice(0, 16), l: Math.round(r.left), r: Math.round(r.right), svgL: Math.round(sr.left), svgR: Math.round(sr.right) });
      }
    }
  }
  out.clippedLabels = out.clippedLabels.slice(0, 12);
  return out;
});
console.log('\n=== CANDIDATE B : /projections/cash-flow ReferenceLine label ===');
console.log(JSON.stringify(B, null, 2));

await browser.close();
