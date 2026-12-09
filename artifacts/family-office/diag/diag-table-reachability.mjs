// diag/diag-table-reachability.mjs — CORRECTED table reachability probe.
//
// WHY THIS FILE EXISTS (2026-12-08)
// Five prior probes (diag-reachability-v2..v7, decisive, decisive2, touch, arbiter, final)
// never produced a verdict that survived its own positive controls. decisive2 reported
//   CTRL_A (overflow:hidden, no panner) verdict=REACHABLE (want UNREACHABLE)  -> FAIL
//   CTRL_B (overflow-x:auto, scrollable)  verdict=UNREACHABLE (want REACHABLE)  -> FAIL
// i.e. BOTH controls were inverted, so every "DEFECT" it printed was void.
//
// THE THREE BUGS THAT BROKE THE PRIOR PROBES
//  1. VERTICAL. Most of these tables sit far below the fold (measured t=1474, t=1799).
//     elementFromPoint() returns null for any point outside the viewport, so a perfectly
//     reachable table read hitOk:false and got flagged "unreachable".
//     FIX: scroll the table into view vertically FIRST (with scroll-behavior forced to
//     `auto`, because the app sets html{scroll-behavior:smooth} which ANIMATES the
//     programmatic scroll and would make every immediate read observe the OLD position).
//  2. FIT vs SCROLL. A table whose content already fits the viewport needs NO panner.
//     The prior probes demanded a panner unconditionally, so /assets and /transactions
//     (tables that FIT) were reported as defects.
//     FIX: classify each table as FITS / SCROLLS / CLIPPED before judging.
//  3. READ-BACK. `p.scrollLeft = max` then reading it straight away can observe the
//     pre-animation value. FIX: set scroll-behavior:auto on the element, assign, read back.
//
// THE TEST
// For each table, take the rightmost CONTENT EDGE (the table's own right edge) and ask:
//   FITS     -> the edge is already inside the viewport                => REACHABLE
//   SCROLLS  -> a user-pannable ancestor (computed overflowX auto|scroll) exists,
//               its scrollLeft MOVES when set to maxScroll (read back), and after that
//               scroll the edge lands inside the viewport AND elementFromPoint() at
//               that edge hits the table itself            => REACHABLE
//   CLIPPED  -> the content is wider than the viewport but NO user-pannable ancestor
//               exists (an overflow:hidden|clip ancestor swallows it) => UNREACHABLE
//
// TWO POSITIVE CONTROLS — if either misbehaves the entire run is VOID:
//   CTRL-A  900px table inside overflow:hidden with NO pannable ancestor -> MUST be UNREACHABLE
//   CTRL-B  900px table inside overflow-x:auto                            -> MUST be REACHABLE
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-table-reachability.mjs
import { chromium } from 'playwright';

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

// Analyse every table on the current page. One page-side pass:
//   1. force scroll-behavior:auto so programmatic scrolls are instant
//   2. scroll the table into view VERTICALLY
//   3. classify FITS / SCROLLS / CLIPPED and (when SCROLLS) scroll the panner to the end
//   4. measure the rightmost content edge + hit-test it
const analysePage = () => page.evaluate((vw) => {
  const vh = window.innerHeight;
  const htmlPrev = document.documentElement.style.scrollBehavior;
  document.documentElement.style.scrollBehavior = 'auto';

  const rows = [];
  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
    // rightmost CONTENT th = last th with text, else the last th (e.g. an actions column)
    let lastTh = ths[ths.length - 1];
    for (let i = ths.length - 1; i >= 0; i--) { if ((ths[i].textContent || '').trim()) { lastTh = ths[i]; break; } }
    if (!lastTh) continue;

    // 1. VERTICAL: bring the table into view (instant, because scroll-behavior is auto)
    try { table.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch {}
    const tr = table.getBoundingClientRect();
    const verticallyInView = tr.top < vh - 10 && tr.bottom > 10;

    // 2. find the nearest user-pannable ancestor + any clipping ancestor
    let panner = null, clipper = null;
    let p = table.parentElement;
    while (p && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      const px = cs.overflowX;
      if (!panner && (px === 'auto' || px === 'scroll') && p.scrollWidth > p.clientWidth + 2) {
        panner = { tag: p.tagName.toLowerCase(), cls: String(p.className || '').slice(0, 56), overflowX: px, clientWidth: p.clientWidth, scrollWidth: p.scrollWidth, maxScroll: p.scrollWidth - p.clientWidth };
      }
      if (!clipper && (px === 'hidden' || px === 'clip')) {
        const pr = p.getBoundingClientRect();
        if (pr.right <= vw + 1) clipper = { tag: p.tagName.toLowerCase(), cls: String(p.className || '').slice(0, 56), overflowX: px, clientWidth: p.clientWidth, scrollWidth: p.scrollWidth };
      }
      p = p.parentElement;
    }

    const edgeBefore = table.getBoundingClientRect().right;
    const lastBefore = lastTh.getBoundingClientRect();

    // 3. classify + (when SCROLLS) drive the panner to its end with a read-back
    let scroll = null;
    const overflows = edgeBefore > vw + 1;
    let kind = 'FITS';
    if (overflows) {
      if (panner) {
        kind = 'SCROLLS';
        scroll = (() => {
          let q = table.parentElement;
          while (q && q !== document.documentElement) {
            const cs = getComputedStyle(q);
            if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) {
              const prev = q.style.scrollBehavior;
              q.style.scrollBehavior = 'auto';
              const before = q.scrollLeft;
              const max = q.scrollWidth - q.clientWidth;
              q.scrollLeft = max;
              const after = q.scrollLeft;
              q.style.scrollBehavior = prev;
              return { before, after, max, moved: after !== before };
            }
            q = q.parentElement;
          }
          return null;
        })();
      } else {
        kind = 'CLIPPED';
      }
    }

    // 4. measure the rightmost edge + hit-test it.
    //    The hit point must be INSIDE the visible intersection of the th and the viewport.
    //    Clamping an offscreen th's centre into the viewport lands on the scroller
    //    (a `div`), not on the th — that is what broke CTRL_B.
    const edge = table.getBoundingClientRect().right;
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

    let verdict;
    if (!overflows) verdict = 'REACHABLE';
    else if (kind === 'SCROLLS' && scroll && scroll.moved && edge <= vw + 1 && hitOk) verdict = 'REACHABLE';
    else verdict = 'UNREACHABLE';

    rows.push({
      headers: names,
      lastHeader: (lastTh.textContent || '').trim(),
      kind, verdict, overflows,
      panner, clipper, scroll,
      verticallyInView,
      edgeBefore: Math.round(edgeBefore),
      edgeAfter: Math.round(edge),
      lastRect: { l: Math.round(last.left), r: Math.round(last.right), t: Math.round(last.top), b: Math.round(last.bottom) },
      hitTag: hit ? hit.tagName.toLowerCase() : null,
      hitCls: hit ? String(hit.className || '').slice(0, 40) : null,
      hitOk
    });

    // restore the panner so each table is judged from a clean slate
    if (scroll) {
      let q = table.parentElement;
      while (q && q !== document.documentElement) {
        const cs = getComputedStyle(q);
        if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) { q.scrollLeft = 0; break; }
        q = q.parentElement;
      }
    }
  }
  document.documentElement.style.scrollBehavior = htmlPrev;
  return rows;
}, VW);

// ---- main per-route pass ----
const results = {};
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const rows = await analysePage();
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  results[route] = { tables: rows.length, unreachable: bad.length, rows: bad };
  console.log(`${bad.length ? 'DEFECT' : 'OK   '} ${route.padEnd(28)} tables=${rows.length} unreachable=${bad.length}`);
  for (const b of bad) {
    console.log(`     last="${b.lastHeader}" kind=${b.kind} panner=${b.panner ? b.panner.cls : 'NONE'} clipper=${b.clipper ? b.clipper.cls : 'none'}`);
    console.log(`     edgeBefore=${b.edgeBefore} edgeAfter=${b.edgeAfter} scroll=${JSON.stringify(b.scroll)} hit=${b.hitTag}/${b.hitCls} hitOk=${b.hitOk} vertInView=${b.verticallyInView}`);
  }
}

// ---- POSITIVE CONTROLS ----
console.log('\n=== POSITIVE CONTROLS ===');
const ctrl = await page.evaluate((vw) => {
  const test = (overflow) => {
    const host = document.createElement('div');
    host.style.cssText = `position:fixed;top:60px;left:8px;width:300px;height:120px;overflow:${overflow};z-index:99999;background:#fff;border:2px solid red`;
    const t = document.createElement('table');
    t.style.cssText = 'width:900px;height:80px;border-collapse:collapse';
    // static markup built with DOM APIs (no innerHTML) — this is a self-authored fixture
    const thead = t.createTHead();
    const htr = thead.insertRow();
    const thA = document.createElement('th'); thA.textContent = 'A'; thA.style.width = '450px';
    const thZ = document.createElement('th'); thZ.textContent = 'Z'; thZ.style.width = '450px';
    htr.appendChild(thA); htr.appendChild(thZ);
    host.appendChild(t);
    document.body.appendChild(host);

    const lastTh = thZ;
    let p = t.parentElement, panner = null;
    while (p && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) { panner = p; break; }
      p = p.parentElement;
    }
    let scroll = null;
    if (panner) {
      const prev = panner.style.scrollBehavior; panner.style.scrollBehavior = 'auto';
      const before = panner.scrollLeft; const max = panner.scrollWidth - panner.clientWidth;
      panner.scrollLeft = max; const after = panner.scrollLeft; panner.style.scrollBehavior = prev;
      scroll = { before, after, max, moved: after !== before };
    }
    const edge = t.getBoundingClientRect().right;
    const r = lastTh.getBoundingClientRect();
    // hit the VISIBLE intersection of the th and the viewport (same rule as the main pass)
    const ix1 = Math.max(r.left, 0);
    const ix2 = Math.min(r.right, vw);
    const iy1 = Math.max(r.top, 0);
    const iy2 = Math.min(r.bottom, window.innerHeight);
    const hasVisible = ix2 > ix1 && iy2 > iy1;
    const cx = hasVisible ? Math.round((ix1 + ix2) / 2) : -1;
    const cy = hasVisible ? Math.round((iy1 + iy2) / 2) : -1;
    const hit = hasVisible ? document.elementFromPoint(cx, cy) : null;
    const hitOk = !!(hit && (hit === lastTh || t.contains(hit)));
    const inside = edge <= vw + 1;
    host.remove();
    const reachable = !!(scroll && scroll.moved && inside && hitOk);
    return { overflow, pannerFound: !!panner, scroll, edge: Math.round(edge), inside, hitTag: hit ? hit.tagName.toLowerCase() : null, hitOk, reachable };
  };
  return { A: test('hidden'), B: test('auto') };
}, VW);

const ctrlAok = ctrl.A.reachable === false;
const ctrlBok = ctrl.B.reachable === true;
console.log(`CTRL_A (overflow:hidden, no panner) : reachable=${ctrl.A.reachable} (want false)  ${ctrlAok ? 'PASS' : 'FAIL'}`);
console.log(`        ${JSON.stringify(ctrl.A)}`);
console.log(`CTRL_B (overflow-x:auto, scrollable)  : reachable=${ctrl.B.reachable} (want true)   ${ctrlBok ? 'PASS' : 'FAIL'}`);
console.log(`        ${JSON.stringify(ctrl.B)}`);

const totalUnreachable = Object.values(results).reduce((a, v) => a + v.unreachable, 0);
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${Object.values(results).filter(v => v.unreachable > 0).length} UNREACHABLE_TABLES=${totalUnreachable}`);
console.log(`CONTROLS ctrlA=${ctrlAok ? 'PASS' : 'FAIL'} ctrlB=${ctrlBok ? 'PASS' : 'FAIL'}`);
console.log(ctrlAok && ctrlBok ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');

await browser.close();
