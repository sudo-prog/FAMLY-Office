// diag/probe-w320.mjs — WCAG 1.4.10 reflow probe at 320 CSS px.
//
// WHY THIS EXISTS: the canonical gates only run at 390x844. A layout that fits at 390 can
// still break at 320 (the WCAG 1.4.10 threshold) — typically a flex row carrying
// `flex-shrink-0` (it refuses to shrink, so its intrinsic width overflows) inside an
// ancestor with `overflow-x:hidden`, which CLIPS the trailing chips instead of scrolling.
//
// WHY docOverflow CANNOT SEE IT: the page's own scroll container is `overflow-x-hidden`, so
// documentElement.scrollWidth never exceeds clientWidth and the canonical gates read
// docOverflow=0 / realOff=0. Only a per-element CLIP measurement catches it — the same
// blind spot that let the 2026-10-25 /vault header defect survive a 27/27 PASS.
//
// CHECKS PER ROUTE at 320x568:
//   1. docOverflow            — document-level horizontal scroll (must be 0)
//   2. clippedInteractive     — interactive elements whose box extends past the viewport AND
//                               are cut off by a hidden/clip ancestor (the real defect class)
//   3. clippedAny             — ANY visible element cut off by a hidden/clip ancestor
//   4. smallTaps              — visible tap targets under 40px
//
// Run: TARGET_URL=<live> node diag/probe-w320.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = Number(process.env.VW || 320);
const VH = Number(process.env.VH || 568);
const PIN = process.env.PIN || '123456';
const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const INTERACTIVE = 'button,a[href],[role=button],[role=tab],[role=option],[role=menuitem],[role=switch],input:not([type=hidden]),select,textarea,summary,[cmdk-item],label:has(input)';

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const up = await ctx.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) {
  await up.evaluate((x) => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await up.waitForTimeout(170);
}
await up.waitForTimeout(700);
await ctx.storageState({ path: 'diag/state-w320.json' });
await up.close();

const scan = async (page) => page.evaluate(({ vw, INTERACTIVE }) => {
  const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  const out = { clippedInteractive: [], clippedAny: [], smallTaps: [] };

  // Walk ancestors and classify the FIRST one that constrains horizontal overflow:
  //   - 'scroll'  -> overflow-x:auto|scroll  => the content is REACHABLE by scrolling. Exempt
  //                  (this is how wide tables are supposed to behave — NOT a defect).
  //   - 'clip'    -> overflow-x:hidden|clip   => the content is CUT OFF, unreachable. Real defect
  //                  IF the clipping ancestor is itself inside the viewport.
  //   - null      -> nothing constrains it => the element overflows the document (also a defect,
  //                  but caught by docOverflow).
  // The walk stops at <body>/<html> so a root clip cannot mask everything.
  const clipperOf = (el) => {
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      const ox = cs.overflowX;
      if (ox === 'auto' || ox === 'scroll') return { kind: 'scroll', tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 55) };
      if (ox === 'hidden' || ox === 'clip' || cs.overflow === 'hidden' || cs.overflow === 'clip') {
        const pr = p.getBoundingClientRect();
        if (pr.right <= vw + 1 && pr.left >= -1) return { kind: 'clip', tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 55), l: Math.round(pr.left), r: Math.round(pr.right) };
        return { kind: 'clip-offviewport', tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 55), l: Math.round(pr.left), r: Math.round(pr.right) };
      }
      p = p.parentElement;
    }
    return null;
  };

  const seen = new Set();
  for (const el of document.querySelectorAll('*')) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
    if (r.right <= vw + 1 && r.left >= -1) continue; // fully inside the viewport
    const clip = clipperOf(el);
    if (!clip || clip.kind !== 'clip') continue;
    const key = el.tagName + '|' + (el.className || '').toString().slice(0, 40) + '|' + Math.round(r.right);
    if (seen.has(key)) continue;
    seen.add(key);
    const rec = { tag: el.tagName.toLowerCase(), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), txt: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24), cls: (el.className || '').toString().slice(0, 60), clip };
    out.clippedAny.push(rec);
    if (el.matches(INTERACTIVE)) out.clippedInteractive.push(rec);
  }

  // small tap targets
  for (const el of document.querySelectorAll(INTERACTIVE)) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 80 || r.bottom < -80) continue;
    if (el.tagName !== 'LABEL' && el.closest('label:has(input)')) continue;
    const lbl = el.tagName === 'LABEL' ? el : null;
    const box = lbl && lbl.getBoundingClientRect().width > r.width ? lbl.getBoundingClientRect() : r;
    out.smallTaps.push({ tag: el.tagName.toLowerCase(), txt: (el.textContent || '').trim().slice(0, 18), w: Math.round(box.width), h: Math.round(box.height) });
  }
  out.smallTaps = out.smallTaps.filter(t => t.w < 40 || t.h < 40);
  out.clippedInteractive = out.clippedInteractive.slice(0, 12);
  out.clippedAny = out.clippedAny.slice(0, 12);
  out.smallTaps = out.smallTaps.slice(0, 12);
  return { docOverflow, ...out };
}, { vw: VW, INTERACTIVE });

const results = {};
let failing = 0;
for (const route of ROUTES) {
  const c = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true, storageState: 'diag/state-w320.json' });
  await c.addInitScript(() => {
    try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
    try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
  });
  const page = await c.newPage();
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch {}
  await page.waitForTimeout(2200);
  const r = await scan(page);
  results[route] = r;
  const bad = r.docOverflow > 0 || r.clippedInteractive.length > 0;
  if (bad) failing++;
  console.log(`${bad ? 'FAIL' : 'OK  '} ${route.padEnd(26)} docOv=${r.docOverflow} clippedInt=${r.clippedInteractive.length} clippedAny=${r.clippedAny.length} smallTaps=${r.smallTaps.length}`);
  for (const ci of r.clippedInteractive.slice(0, 5)) {
    console.log(`      CLIPPED ${ci.tag} ${ci.l}->${ci.r} "${ci.txt}" [${ci.cls}] by ${ci.clip.tag} ${ci.clip.l}->${ci.clip.r} [${ci.clip.cls}]`);
  }
  for (const st of r.smallTaps.slice(0, 5)) console.log(`      SMALL ${st.tag} ${st.w}x${st.h} "${st.txt}"`);
  await c.close();
}
await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} FAILING=${failing}`);
const fs = await import('node:fs');
fs.writeFileSync(`verify-report-w${VW}.json`, JSON.stringify({ _target: BASE, _viewport: `${VW}x${VH}`, _routes: results }, null, 2));
console.log(failing ? 'W320_PROBE_FAIL' : 'W320_PROBE_PASS');
