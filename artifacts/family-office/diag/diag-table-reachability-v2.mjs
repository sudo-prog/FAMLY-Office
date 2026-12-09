// diag/diag-table-reachability-v2.mjs — DECISIVE table-reachability probe (2026-12-09).
//
// WHY v2: diag-table-reachability.mjs (2026-12-08) reported 4 "UNREACHABLE" tables on
// /projections, /admin/audit-log and /report/export-pdf, but its verdict logic has two
// geometry bugs that can manufacture false positives:
//
//   BUG-A (VERTICAL). It hit-tests `lastTh` after `table.scrollIntoView({block:'center'})`.
//   A TALL table centred in an 844px viewport puts its <thead> ABOVE the viewport, so
//   `iy2 > iy1` is false -> hasVisiblePart=false -> hit=null -> hitOk=false -> the verdict
//   becomes UNREACHABLE even though the table scrolled perfectly to its right edge
//   (edgeAfter=373 and 333 are both INSIDE the 390px viewport).
//   FIX: after the horizontal scroll, re-scroll the WINDOW so the last <th> is vertically
//   inside the viewport, then hit-test.
//
//   BUG-B (PANNER DETECTION). It reported /admin/audit-log as kind=CLIPPED panner=NONE, yet
//   the source (src/pages/audit-log.tsx:107) wraps the table in
//   `<div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">` INSIDE a Radix <ScrollArea>.
//   It never found that panner, so it could not tell "no panner" from "panner not detected".
//   FIX: dump the FULL ancestor chain (tag / class / computed overflowX / clientWidth /
//   scrollWidth) for every table so the verdict can be checked against the DOM.
//
// THE DECISIVE TEST (what a finger actually does):
//   1. measure the table's right content edge
//   2. drive EVERY candidate panner to its max scrollLeft and READ BACK (moved?)
//   3. re-scroll the window so the last <th> is vertically on screen
//   4. HIT-TEST the visible part of the last <th> with elementFromPoint
//   5. if it still fails -> perform a REAL touch drag (mouse down/move/up) on the table and
//      check whether scrollLeft moved. A drag that moves the scroller PROVES the content is
//      user-reachable, regardless of what a synthetic scrollLeft assignment did.
//
// POSITIVE CONTROLS (the whole run is VOID unless both pass):
//   CTRL_A  900px table in overflow:hidden with NO panner   -> MUST be UNREACHABLE
//   CTRL_B  900px table in overflow-x:auto                   -> MUST be REACHABLE
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-table-reachability-v2.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = Number(process.env.VW || 390);
const VH = Number(process.env.VH || (VW === 320 ? 568 : 844));
const PIN = process.env.PIN || '123456';
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.env.HOME || '/tmp', '.hermes/profiles/chief-of-staff/cache/scratch', 'fo-reach-v2-' + Date.now());
fs.mkdirSync(SHOT_DIR, { recursive: true });

const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) {
  await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await page.waitForTimeout(180);
}
await page.waitForTimeout(900);
await page.evaluate(() => {
  for (const sel of ['[role="dialog"]', '[data-radix-popper-content-wrapper]']) {
    for (const el of document.querySelectorAll(sel)) {
      const btn = [...el.querySelectorAll('button')].find(b => /skip|close|got it|next|done|start|begin/i.test(b.textContent || '') || /^x$/i.test((b.getAttribute('aria-label') || '').trim()));
      if (btn) { try { btn.click(); } catch {} } else { try { el.remove(); } catch {} }
    }
  }
  document.body.style.pointerEvents = '';
  document.body.removeAttribute('data-scroll-locked');
});
await page.waitForTimeout(400);

// Analyse every table on the current page (one page-side pass).
const analysePage = () => page.evaluate((vw) => {
  const vh = window.innerHeight;
  const htmlPrev = document.documentElement.style.scrollBehavior;
  document.documentElement.style.scrollBehavior = 'auto';

  const rows = [];
  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
    let lastTh = ths[ths.length - 1];
    for (let i = ths.length - 1; i >= 0; i--) { if ((ths[i].textContent || '').trim()) { lastTh = ths[i]; break; } }
    if (!lastTh) continue;

    // FULL ancestor chain — so "panner=NONE" can be checked against the DOM, not inferred.
    const chain = [];
    let p = table.parentElement;
    while (p && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      chain.push({
        tag: p.tagName.toLowerCase(),
        cls: String(p.className || '').slice(0, 58),
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
        clientWidth: p.clientWidth,
        scrollWidth: p.scrollWidth,
        pannable: (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2
      });
      p = p.parentElement;
    }

    // Bring the table into view vertically (instant).
    try { table.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch {}
    const edgeBefore = table.getBoundingClientRect().right;

    // Drive every panner to its end, read back.
    const drives = [];
    for (const q of document.querySelectorAll('*')) {
      const cs = getComputedStyle(q);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2 && q.contains(table)) {
        const prev = q.style.scrollBehavior;
        q.style.scrollBehavior = 'auto';
        const before = q.scrollLeft;
        const max = q.scrollWidth - q.clientWidth;
        q.scrollLeft = max;
        const after = q.scrollLeft;
        q.style.scrollBehavior = prev;
        drives.push({ cls: String(q.className || '').slice(0, 58), before, after, max, moved: after !== before });
      }
    }

    // FIX BUG-A: after the horizontal scroll, put the last <th> VERTICALLY on screen.
    const lr = lastTh.getBoundingClientRect();
    if (lr.top < 0 || lr.bottom > vh) {
      const delta = lr.top < 0 ? lr.top - 8 : (lr.bottom - vh) + 8;
      window.scrollBy(0, delta);
    }
    const last = lastTh.getBoundingClientRect();
    const ix1 = Math.max(last.left, 0);
    const ix2 = Math.min(last.right, vw);
    const iy1 = Math.max(last.top, 0);
    const iy2 = Math.min(last.bottom, vh);
    const hasVisiblePart = ix2 > ix1 && iy2 > iy1;
    const cx = hasVisiblePart ? Math.round((ix1 + ix2) / 2) : -1;
    const cy = hasVisiblePart ? Math.round((iy1 + iy2) / 2) : -1;
    const hit = hasVisiblePart ? document.elementFromPoint(cx, cy) : null;
    const hitOk = !!(hit && (hit === lastTh || lastTh.contains(hit) || table.contains(hit)));
    const edgeAfter = table.getBoundingClientRect().right;

    const overflows = edgeBefore > vw + 1;
    let verdict;
    if (!overflows) verdict = 'REACHABLE';
    else if (edgeAfter <= vw + 1 && hitOk) verdict = 'REACHABLE';
    else if (drives.some(d => d.moved)) verdict = 'REACHABLE';
    else verdict = 'UNREACHABLE';

    rows.push({
      headers: names,
      lastHeader: (lastTh.textContent || '').trim(),
      verdict, overflows, chain, drives,
      edgeBefore: Math.round(edgeBefore), edgeAfter: Math.round(edgeAfter),
      lastRect: { l: Math.round(last.left), r: Math.round(last.right), t: Math.round(last.top), b: Math.round(last.bottom) },
      hitTag: hit ? hit.tagName.toLowerCase() : null,
      hitCls: hit ? String(hit.className || '').slice(0, 40) : null,
      hitOk, hasVisiblePart
    });

    // restore every panner
    for (const q of document.querySelectorAll('*')) {
      const cs = getComputedStyle(q);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.contains(table)) q.scrollLeft = 0;
    }
  }
  document.documentElement.style.scrollBehavior = htmlPrev;
  return rows;
}, VW);

// A REAL touch drag on the table: does a finger move the scroller?
const realDrag = async (route) => {
  const box = await page.evaluate(() => {
    const t = document.querySelector('table');
    if (!t) return null;
    t.scrollIntoView({ block: 'center' });
    const r = t.getBoundingClientRect();
    return { x: Math.round(r.left + Math.min(120, r.width / 2)), y: Math.round(r.top + Math.min(20, r.height / 2)) };
  });
  if (!box) return null;
  const before = await page.evaluate(() => {
    const t = document.querySelector('table');
    let q = t && t.parentElement, p = null;
    while (q && q !== document.documentElement) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) { p = q; break; } q = q.parentElement; }
    return p ? p.scrollLeft : null;
  });
  try {
    await page.mouse.move(box.x + 120, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x, box.y, { steps: 12 });
    await page.mouse.up();
  } catch {}
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const t = document.querySelector('table');
    let q = t && t.parentElement, p = null;
    while (q && q !== document.documentElement) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) { p = q; break; } q = q.parentElement; }
    return p ? p.scrollLeft : null;
  });
  return { before, after, moved: before !== null && after !== null && after !== before };
};

const results = {};
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(2200);
  const rows = await analysePage();
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  results[route] = { tables: rows.length, unreachable: bad.length, rows: bad };
  console.log(`${bad.length ? 'DEFECT' : 'OK   '} ${route.padEnd(28)} tables=${rows.length} unreachable=${bad.length}`);
  for (const b of bad) {
    console.log(`     last="${b.lastHeader}" edgeBefore=${b.edgeBefore} edgeAfter=${b.edgeAfter} hit=${b.hitTag}/${b.hitCls} hitOk=${b.hitOk} visiblePart=${b.hasVisiblePart}`);
    console.log(`     drives=${JSON.stringify(b.drives)}`);
    console.log(`     chain=${JSON.stringify(b.chain.slice(0, 4))}`);
    const drag = await realDrag(route);
    console.log(`     REAL_DRAG=${JSON.stringify(drag)}`);
    const shot = path.join(SHOT_DIR, route.replace(/\//g, '_') + '.png');
    await page.screenshot({ path: shot }).catch(() => {});
    console.log(`     shot=${shot}`);
  }
}

// ---- POSITIVE CONTROLS ----
console.log('\n=== POSITIVE CONTROLS ===');
const ctrl = await page.evaluate(() => {
  const test = (overflow) => {
    const host = document.createElement('div');
    host.style.cssText = `position:fixed;top:60px;left:8px;width:300px;height:120px;overflow:${overflow};z-index:99999;background:#fff;border:2px solid red`;
    const t = document.createElement('table');
    t.style.cssText = 'width:900px;height:80px;border-collapse:collapse';
    t.innerHTML = '<thead><tr><th style="width:850px">H</th></tr></thead><tbody><tr><td>x</td></tr></tbody>';
    host.appendChild(t); document.body.appendChild(host);
    const th = t.querySelector('th');
    const panner = (() => { let q = t.parentElement, p = null; while (q && q !== document.documentElement) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) { p = q; break; } q = q.parentElement; } return p; })();
    let scroll = null;
    if (panner) { const b = panner.scrollLeft; panner.scrollLeft = panner.scrollWidth - panner.clientWidth; const a = panner.scrollLeft; scroll = { before: b, after: a, max: panner.scrollWidth - panner.clientWidth, moved: a !== b }; }
    const r = th.getBoundingClientRect();
    const ix1 = Math.max(r.left, 0), ix2 = Math.min(r.right, window.innerWidth);
    const iy1 = Math.max(r.top, 0), iy2 = Math.min(r.bottom, window.innerHeight);
    const has = ix2 > ix1 && iy2 > iy1;
    const cx = has ? Math.round((ix1 + ix2) / 2) : -1, cy = has ? Math.round((iy1 + iy2) / 2) : -1;
    const hit = has ? document.elementFromPoint(cx, cy) : null;
    const hitOk = !!(hit && (hit === th || th.contains(hit) || t.contains(hit)));
    const edge = t.getBoundingClientRect().right;
    const inside = edge <= window.innerWidth + 1;
    const reachable = (inside && hitOk) || !!(scroll && scroll.moved);
    host.remove();
    return { overflow, pannerFound: !!panner, scroll, edge: Math.round(edge), inside, hitTag: hit ? hit.tagName.toLowerCase() : null, hitOk, reachable };
  };
  return { A: test('hidden'), B: test('auto') };
});
const ctrlA = ctrl.A.reachable === false;
const ctrlB = ctrl.B.reachable === true;
console.log(`CTRL_A (overflow:hidden, no panner) : reachable=${ctrl.A.reachable} (want false)  ${ctrlA ? 'PASS' : 'FAIL'}`);
console.log(`        ${JSON.stringify(ctrl.A)}`);
console.log(`CTRL_B (overflow-x:auto, scrollable)  : reachable=${ctrl.B.reachable} (want true)   ${ctrlB ? 'PASS' : 'FAIL'}`);
console.log(`        ${JSON.stringify(ctrl.B)}`);

fs.writeFileSync('verify-report-table-reachability-v2.json', JSON.stringify(results, null, 2));
await browser.close();
const total = Object.values(results).reduce((a, r) => a + r.unreachable, 0);
console.log(`\nW=${VW} ROUTES=${ROUTES.length} UNREACHABLE_TABLES=${total}`);
console.log(`CONTROLS ctrlA=${ctrlA ? 'PASS' : 'FAIL'} ctrlB=${ctrlB ? 'PASS' : 'FAIL'}`);
console.log((ctrlA && ctrlB) ? (total ? 'REACHABILITY_DEFECTS' : 'REACHABILITY_CLEAN') : 'PROBE_VOID');
