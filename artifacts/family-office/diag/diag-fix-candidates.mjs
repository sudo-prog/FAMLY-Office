// diag/diag-fix-candidates.mjs — EMPIRICALLY TEST candidate fixes for the 3 confirmed
// unreachable-content defects, by mutating the LIVE DOM and re-measuring reachability.
// Nothing in src/ is touched; this decides WHICH fix to ship.
//
// D1 /admin/audit-log : the Radix ScrollArea viewport (overflow-x:hidden, 356px) clips a
//   724px table. The inner `overflow-x-auto` wrapper never scrolls because the Radix
//   inner div (display:table; min-width:100%) shrink-wraps it to 740px.
//   Candidates: (a) viewport overflow-x:auto  (b) wrapper given a definite width
//   (c) drop ScrollArea for a plain overflow-y-auto div  (d) Radix horizontal ScrollBar.
// D2 /projections      : Card(overflow-hidden) clips 16px of the `overflow-x-auto
//   -mx-4 px-4` wrapper => is the LAST column unreachable at max scroll?
// D3 /projections/cash-flow : recharts ReferenceLine label position:"right" renders a
//   <text> at 357->393 while the svg is 33->357 (overflow:hidden) => never painted.
//   Candidates: position insideRight / insideTopRight / remove label / right-aligned chart margin.
//
// REACHABILITY TEST for a table column: scroll the horizontal container to its END, then
// hit-test the right-most header cell's centre. Reachable == the hit resolves to that th
// (or its text), not to an ancestor that clips it.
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

// ================= D1 : audit-log =================
await page.goto(BASE + '/admin/audit-log', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const D1 = await page.evaluate(() => {
  const V = window.innerWidth;
  const out = {};
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; };
  const vp = document.querySelector('[data-radix-scroll-area-viewport]');
  const wrap = document.querySelector('div.overflow-x-auto');
  const table = document.querySelector('table');
  const lastTh = table ? [...table.querySelectorAll('thead th')].pop() : null;

  const reachability = () => {
    if (!lastTh) return { note: 'no table' };
    // scroll every horizontal container to its end
    for (const c of [wrap, vp]) if (c) c.scrollLeft = 99999;
    const r = lastTh.getBoundingClientRect();
    const cx = Math.min(V - 2, Math.max(1, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 2, Math.max(1, r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    const reachable = hit === lastTh || (hit && lastTh.contains(hit));
    const res = {
      lastThTxt: (lastTh.textContent || '').trim(),
      lastThBox: box(lastTh),
      probe: { x: Math.round(cx), y: Math.round(cy) },
      hitTag: hit ? hit.tagName.toLowerCase() : null,
      hitTxt: hit ? (hit.textContent || '').trim().slice(0, 20) : null,
      reachable,
      wrapScrollLeft: wrap ? wrap.scrollLeft : null,
      vpScrollLeft: vp ? vp.scrollLeft : null
    };
    for (const c of [wrap, vp]) if (c) c.scrollLeft = 0;
    return res;
  };

  out.baseline = {
    vp: vp ? { ...box(vp), overflowX: getComputedStyle(vp).overflowX, clientWidth: vp.clientWidth, scrollWidth: vp.scrollWidth } : null,
    wrap: wrap ? { ...box(wrap), overflowX: getComputedStyle(wrap).overflowX, clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth } : null,
    reach: reachability()
  };

  // (a) viewport overflow-x:auto
  if (vp) {
    const prev = vp.style.overflowX;
    vp.style.overflowX = 'auto';
    out.candidateA_viewportAuto = {
      vpOverflowX: getComputedStyle(vp).overflowX, vpClient: vp.clientWidth, vpScroll: vp.scrollWidth, reach: reachability()
    };
    vp.style.overflowX = prev;
  }

  // (b) wrapper given a definite width equal to the viewport width
  if (wrap && vp) {
    const prev = wrap.style.width;
    wrap.style.width = vp.clientWidth + 'px';
    out.candidateB_wrapperFixedWidth = {
      wrap: { ...box(wrap), clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth }, reach: reachability()
    };
    wrap.style.width = prev;
  }

  // (c) plain div replacement: emulate by making the viewport overflow-y:auto + overflow-x:visible
  //     AND constraining the wrapper to 100% of the viewport (what a plain block div would do)
  if (vp && wrap) {
    const prevVp = vp.style.cssText, prevWrap = wrap.style.cssText;
    vp.style.overflowY = 'auto'; vp.style.overflowX = 'visible';
    wrap.style.width = '100%'; wrap.style.marginLeft = '0'; wrap.style.marginRight = '0';
    out.candidateC_plainBlock = {
      vpOverflowX: getComputedStyle(vp).overflowX,
      wrap: { ...box(wrap), clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth }, reach: reachability()
    };
    vp.style.cssText = prevVp; wrap.style.cssText = prevWrap;
  }

  // (d) Radix-style: give the wrapper min-width:100% + width:100% AND let the viewport scroll
  if (vp && wrap) {
    const prevVp = vp.style.cssText, prevWrap = wrap.style.cssText;
    vp.style.overflowX = 'scroll';
    wrap.style.width = '100%'; wrap.style.marginLeft = '0'; wrap.style.marginRight = '0';
    out.candidateD_vpScroll = {
      vpOverflowX: getComputedStyle(vp).overflowX, vpClient: vp.clientWidth, vpScroll: vp.scrollWidth,
      wrap: { ...box(wrap), clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth }, reach: reachability()
    };
    vp.style.cssText = prevVp; wrap.style.cssText = prevWrap;
  }
  return out;
});
console.log('=== D1 /admin/audit-log candidate comparison ===');
console.log(JSON.stringify(D1, null, 2));

// ================= D2 : projections =================
await page.goto(BASE + '/projections', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);
const D2 = await page.evaluate(() => {
  const V = window.innerWidth;
  const wrap = document.querySelector('div.overflow-x-auto');
  const table = wrap ? wrap.querySelector('table') : null;
  const ths = table ? [...table.querySelectorAll('thead th')] : [];
  const lastTh = ths[ths.length - 1];
  const card = wrap ? wrap.closest('.overflow-hidden') : null;
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; };
  const test = () => {
    if (!lastTh) return { note: 'no table' };
    if (wrap) wrap.scrollLeft = 99999;
    const r = lastTh.getBoundingClientRect();
    const cx = Math.min(V - 2, Math.max(1, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 2, Math.max(1, r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    const res = {
      lastThTxt: (lastTh.textContent || '').trim(),
      lastThBox: box(lastTh),
      probe: { x: Math.round(cx), y: Math.round(cy) },
      hitTag: hit ? hit.tagName.toLowerCase() : null,
      hitCls: hit ? String(hit.className || '').slice(0, 40) : null,
      hitTxt: hit ? (hit.textContent || '').trim().slice(0, 20) : null,
      reachable: hit === lastTh || (hit && lastTh.contains(hit)),
      wrapScrollLeft: wrap ? wrap.scrollLeft : null,
      wrapScroll: wrap ? { clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth } : null,
      cardBox: card ? box(card) : null
    };
    if (wrap) wrap.scrollLeft = 0;
    return res;
  };
  const out = { baseline: test() };
  // variant: remove the negative-margin bleed (no -mx-4/px-4)
  if (wrap) {
    const prev = wrap.style.cssText;
    wrap.style.marginLeft = '0'; wrap.style.marginRight = '0'; wrap.style.paddingLeft = '0'; wrap.style.paddingRight = '0';
    out.noBleed = { wrapBox: box(wrap), test: test() };
    wrap.style.cssText = prev;
  }
  // variant: card overflow visible
  if (card) {
    const prev = card.style.overflow;
    card.style.overflow = 'visible';
    out.cardVisible = { cardBox: box(card), test: test() };
    card.style.overflow = prev;
  }
  return out;
});
console.log('\n=== D2 /projections candidate comparison ===');
console.log(JSON.stringify(D2, null, 2));

// ================= D3 : cash-flow ReferenceLine label =================
await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);
const D3 = await page.evaluate(() => {
  const out = { surfaces: [] };
  const svg = document.querySelector('svg.recharts-surface');
  const findLabel = () => {
    for (const s of document.querySelectorAll('svg.recharts-surface')) {
      const t = [...s.querySelectorAll('text')].find(x => /current/i.test(x.textContent || ''));
      if (t) return { svg: s, text: t };
    }
    return null;
  };
  const measure = () => {
    const f = findLabel();
    if (!f) return { note: 'label not found' };
    const sr = f.svg.getBoundingClientRect(), tr = f.text.getBoundingClientRect();
    const cx = Math.min(window.innerWidth - 2, Math.max(0, tr.left + tr.width / 2));
    const cy = Math.min(window.innerHeight - 2, Math.max(0, tr.top + tr.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    return {
      txt: (f.text.textContent || '').trim(),
      textBox: { l: Math.round(tr.left), r: Math.round(tr.right), w: Math.round(tr.width) },
      svgBox: { l: Math.round(sr.left), r: Math.round(sr.right), w: Math.round(sr.width) },
      clipped: tr.right > sr.right + 0.5 || tr.left < sr.left - 0.5,
      overflowPx: Math.round(tr.right - sr.right),
      hitIsLabel: hit === f.text,
      paintable: !(tr.right > sr.right + 0.5 || tr.left < sr.left - 0.5)
    };
  };
  out.baseline = measure();
  // What does recharts actually render for position:"right"? Inspect the attribute + parent group.
  const f = findLabel();
  if (f) {
    out.rendered = {
      textAttrs: { x: f.text.getAttribute('x'), y: f.text.getAttribute('y'), textAnchor: f.text.getAttribute('text-anchor') },
      parentGCls: f.text.parentElement ? String(f.text.parentElement.getAttribute('class') || '') : null,
      svgViewBox: f.svg.getAttribute('viewBox'),
      svgOverflow: getComputedStyle(f.svg).overflow,
      svgParentCls: f.svg.parentElement ? String(f.svg.parentElement.className || '').slice(0, 50) : null,
      responsiveContainerStyle: f.svg.closest('[style]') ? String(f.svg.closest('[style]').getAttribute('style') || '').slice(0, 120) : null
    };
  }
  return out;
});
console.log('\n=== D3 /projections/cash-flow ReferenceLine label ===');
console.log(JSON.stringify(D3, null, 2));

await browser.close();
