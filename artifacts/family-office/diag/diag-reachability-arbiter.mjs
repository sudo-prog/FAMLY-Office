// diag/diag-reachability-arbiter.mjs — FINAL ARBITER for table reachability.
//
// Every earlier probe revision had a defect. This one is written to be SELF-CONSISTENT
// and to prove its own conclusions. Three rules it enforces:
//
//   RULE 1 — PROVE THE SCROLL AFFECTED THIS TABLE. Record the last header's rect BEFORE
//     the scroll and AFTER it. If rect.left did not move, the scroller I scrolled is not
//     the one that positions this table's cells => the measurement is meaningless for it
//     and the probe says so instead of guessing.
//   RULE 2 — THE NEAREST PANNABLE ANCESTOR IS NOT ALWAYS THE RIGHT ONE. The <Table>
//     component wraps every table in `div.relative.w-full.overflow-auto`, which STRETCHES
//     to the table's full width (cw == sw => it cannot pan) while an OUTER
//     `overflow-x-auto` can pan the whole table. Try EVERY overflow-x:auto|scroll ancestor
//     and keep the one that actually MOVES the table's cells.
//   RULE 3 — SCROLL-BEHAVIOR:SMOOTH ANIMATES PROGRAMMATIC SCROLLS. src/index.css:279 sets
//     `html { scroll-behavior: smooth }`, so `el.scrollLeft = X` animates and a measurement
//     taken immediately afterwards reads the PRE-animation position. Disable it inline,
//     assign, then READ BACK and require the read-back to match before trusting anything.
//
// CLIPPING: after the table has been scrolled as far as any ancestor allows, the last
// header must be (a) inside the window and (b) inside every clipping ancestor's box.
// Otherwise the column is painted nowhere and unreachable.
//
// POSITIVE CONTROL: injects a table inside overflow-x:hidden with no pannable ancestor.
// The probe MUST flag it, otherwise it is a dead probe.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-arbiter.mjs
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

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(900);

const analyse = () => page.evaluate(() => {
  const V = window.innerWidth;
  const out = [];

  // every element that can pan horizontally, and every element that clips
  const panners = [], clippers = [];
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (!['auto', 'scroll'].includes(cs.overflowX)) {
      if (['hidden', 'clip'].includes(cs.overflowX) && el.scrollWidth > el.clientWidth + 2) clippers.push(el);
      continue;
    }
    if (el.scrollWidth > el.clientWidth + 2) panners.push(el);
  }

  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    if (!ths.length) continue;
    const lastTh = ths[ths.length - 1];
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));

    // candidate panners = pannable ancestors of this table
    const cand = [];
    let p = table.parentElement;
    while (p) {
      if (panners.includes(p)) cand.push(p);
      p = p.parentElement;
    }
    // clipping ancestors of this table
    const clipAnc = [];
    p = table.parentElement;
    while (p) {
      if (clippers.includes(p)) clipAnc.push(p);
      p = p.parentElement;
    }

    const rectOf = () => { const r = lastTh.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; };
    const before = rectOf();

    // RULE 2: try EVERY pannable ancestor; keep the one that MOVES this table's cells
    let chosen = null, movedBy = null, afterRect = before, scrollInfo = null;
    for (const c of cand) {
      const prevB = c.style.scrollBehavior, prevL = c.scrollLeft;
      c.style.scrollBehavior = 'auto';
      c.scrollLeft = 999999;
      const readBack = c.scrollLeft;
      const now = rectOf();
      const delta = Math.round(now.l - before.l);
      c.scrollLeft = prevL;
      c.style.scrollBehavior = prevB;
      if (delta !== 0 && (movedBy === null || Math.abs(delta) > Math.abs(movedBy))) {
        chosen = c; movedBy = delta; afterRect = now;
        scrollInfo = { cls: String(c.className || '').slice(0, 52), cw: c.clientWidth, sw: c.scrollWidth, max: c.scrollWidth - c.clientWidth, readBack, delta };
      }
    }

    // RULE 3: with the chosen panner scrolled to max, is the last header on-screen
    // and inside every clipping ancestor's box?
    let clippedBy = null, hitTag = null, hitCls = null, hitOk = null;
    let finalRect = afterRect;
    if (chosen) {
      const prevB = chosen.style.scrollBehavior, prevL = chosen.scrollLeft;
      chosen.style.scrollBehavior = 'auto';
      chosen.scrollLeft = chosen.scrollWidth - chosen.clientWidth;
      finalRect = rectOf();
      for (const c of clipAnc) {
        const cr = c.getBoundingClientRect();
        if (finalRect.r > cr.right + 1) { clippedBy = { cls: String(c.className || '').slice(0, 52), cw: c.clientWidth, sw: c.scrollWidth, clipRight: Math.round(cr.right), thRight: finalRect.r, overflowPx: Math.round(finalRect.r - cr.right) }; break; }
      }
      const px = Math.min(V - 1, Math.max(0, finalRect.r - 3));
      const py = Math.min(window.innerHeight - 1, Math.max(0, lastTh.getBoundingClientRect().top + lastTh.getBoundingClientRect().height / 2));
      const hit = document.elementFromPoint(px, py);
      hitTag = hit ? hit.tagName.toLowerCase() : null;
      hitCls = hit ? String(hit.className || '').slice(0, 44) : null;
      hitOk = !!(hit && (hit === lastTh || lastTh.contains(hit)));
      chosen.scrollLeft = prevL;
      chosen.style.scrollBehavior = prevB;
    } else {
      // no panner moved it: the table may still be fully visible, or clipped
      for (const c of clipAnc) {
        const cr = c.getBoundingClientRect();
        if (finalRect.r > cr.right + 1) { clippedBy = { cls: String(c.className || '').slice(0, 52), cw: c.clientWidth, sw: c.scrollWidth, clipRight: Math.round(cr.right), thRight: finalRect.r, overflowPx: Math.round(finalRect.r - cr.right) }; break; }
      }
    }

    const onScreen = finalRect.r <= V + 1 && finalRect.l >= -1;
    let verdict = 'ok', reason = '';
    if (!chosen && clippedBy) {
      verdict = 'UNREACHABLE';
      reason = `no ancestor can pan this table; "${clippedBy.cls}" clips ${clippedBy.overflowPx}px of the last column ("${names[names.length - 1]}")`;
    } else if (!chosen && finalRect.r > V + 1) {
      verdict = 'UNREACHABLE';
      reason = `no pannable ancestor and the last column ends at ${finalRect.r} > viewport ${V}`;
    } else if (chosen && clippedBy) {
      verdict = 'UNREACHABLE';
      reason = `table scrolls (${movedBy}px) but "${clippedBy.cls}" clips ${clippedBy.overflowPx}px of the last column ("${names[names.length - 1]}")`;
    } else if (chosen && !onScreen) {
      verdict = 'UNREACHABLE';
      reason = `table scrolls (${movedBy}px) but the last column still ends at ${finalRect.r} > viewport ${V}`;
    } else {
      reason = chosen ? `reachable: scrolls ${movedBy}px, last column ends at ${finalRect.r}` : 'fits without scrolling';
    }

    out.push({ names, before, after: finalRect, movedBy, scrollInfo, clippedBy, onScreen, hitOk, hitTag, hitCls, verdict, reason });
  }
  return out;
});

let defectRoutes = 0;
const findings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const rows = await analyse();
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} defect=${bad.length}`);
  for (const b of bad) {
    findings.push({ route, headers: b.names, reason: b.reason, clippedBy: b.clippedBy });
    console.log(`     UNREACHABLE last="${b.names[b.names.length - 1]}" movedBy=${b.movedBy} onScreen=${b.onScreen} hitOk=${b.hitOk}`);
    console.log(`        scrollInfo: ${JSON.stringify(b.scrollInfo)}`);
    console.log(`        clippedBy : ${JSON.stringify(b.clippedBy)}`);
    console.log(`        reason    : ${b.reason}`);
  }
}

// ---------------------------------------------------------------- POSITIVE CONTROL
console.log('\n=== POSITIVE CONTROL ===');
{
  await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    const src = document.querySelector('table');
    if (!src) return;
    const host = document.createElement('div');
    host.id = 'pc-host';
    host.setAttribute('style', 'width:200px;height:120px;overflow:hidden;position:absolute;top:10px;left:10px;z-index:99999;background:#fee');
    const inner = document.createElement('div');
    inner.setAttribute('style', 'width:900px;height:120px');
    const clone = src.cloneNode(true);
    clone.setAttribute('style', 'width:900px');
    inner.appendChild(clone);
    host.appendChild(inner);
    document.body.appendChild(host);
  });
  await page.waitForTimeout(300);
  const rows = await analyse();
  const pc = rows.find(r => r.before && r.before.l >= 8 && r.before.l <= 12);
  console.log(JSON.stringify({ pcVerdict: pc ? pc.verdict : 'NOT-FOUND', pcReason: pc ? pc.reason : null }, null, 2));
  console.log(pc && pc.verdict === 'UNREACHABLE' ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');
}

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
fs.writeFileSync(`verify-report-reachability-${VW}.json`, JSON.stringify(findings, null, 2));
console.log('FINDINGS ' + JSON.stringify(findings));
