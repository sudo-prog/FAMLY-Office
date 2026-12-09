// diag/diag-reachability-v3.mjs — GROUND-TRUTH table reachability probe.
//
// Supersedes v1/v2 (both produced false positives). What was wrong:
//
//  v1: hit-tested the last header at a CLAMPED viewport coordinate
//      (py = min(innerHeight-1, ...)). A table below the fold resolved to an
//      UNRELATED element -> bogus "UNREACHABLE".
//  v2: added vertical scrollIntoView, but the app scrolls inside a
//      `flex-1 overflow-y-auto` container, so window-level scrollIntoView moved
//      nothing and the header stayed outside the viewport -> "INCONCLUSIVE".
//  BOTH: walked ANCESTORS only for the horizontal scroller. src/index.css:514-524
//      makes the <table> ITSELF a scroll container at <=640px
//      (display:block; width:100%; overflow-x:auto), so the real panner was missed.
//
// v3 corrections:
//   1. The scroller search includes the TABLE ITSELF plus every ancestor.
//   2. Vertical positioning scrolls the real overflow-y ancestor (not the window).
//   3. Horizontal scroll is applied to the real panner and READ BACK.
//   4. The hit-test point is the header's OWN box, and the header must be inside
//      the viewport for the hit-test to mean anything.
//   5. Invisible tables (display:none / zero size) are skipped — they cannot be
//      reached but also cannot be seen, so they are not defects.
//   6. POSITIVE CONTROL: injects a 900px table inside overflow:hidden with NO
//      panner. The probe MUST flag it, otherwise the probe is dead.
//
// Verdict rule (the actual defect):
//   UNREACHABLE <= no panner can pan the table AND the last column's right edge
//                  sits outside the viewport (the data is in the DOM but no
//                  gesture reveals it), OR a panner exists but after scrolling
//                  to its end the last column is still clipped.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-v3.mjs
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
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(900);

// Bring a table into view by scrolling the real overflow-y ancestor.
const revealTable = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return { ok: false };
  const r = t.getBoundingClientRect();
  if (r.top >= 0 && r.bottom <= window.innerHeight) return { ok: true, already: true };
  // find the nearest scrollable-y ancestor (or the document scroller)
  let p = t.parentElement, scroller = null;
  while (p) {
    const cs = getComputedStyle(p);
    if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && p.scrollHeight > p.clientHeight + 2) { scroller = p; break; }
    p = p.parentElement;
  }
  if (scroller) {
    const sr = scroller.getBoundingClientRect();
    scroller.scrollTop += (r.top + r.height / 2) - (sr.top + sr.height / 2);
  } else {
    window.scrollBy(0, r.top - window.innerHeight / 3);
  }
  return { ok: true, scroller: scroller ? String(scroller.className || '').slice(0, 40) : 'window' };
}, idx);

const analyse = () => page.evaluate(() => {
  const V = window.innerWidth;
  const out = [];
  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 16));
    const lastTh = ths[ths.length - 1];
    const tr = table.getBoundingClientRect();

    // invisible tables cannot be reached but also cannot be seen -> not a defect
    const csTable = getComputedStyle(table);
    if (csTable.display === 'none' || tr.width <= 0 || tr.height <= 0) {
      out.push({ headers: names, verdict: 'skipped', reason: `invisible (display=${csTable.display}, ${Math.round(tr.width)}x${Math.round(tr.height)})`, tableBox: { l: Math.round(tr.left), r: Math.round(tr.right) } });
      continue;
    }

    // scroller candidates: the TABLE ITSELF + every ancestor
    const anc = [];
    let p = table;
    while (p && anc.length < 12) {
      const cs = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      anc.push({
        tag: p.tagName.toLowerCase(),
        cls: String(p.className || '').slice(0, 52),
        isSelf: p === table,
        overflowX: cs.overflowX,
        userScrollable: cs.overflowX === 'auto' || cs.overflowX === 'scroll',
        clientWidth: p.clientWidth,
        scrollWidth: p.scrollWidth,
        canPan: (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2,
        boxL: Math.round(pr.left), boxR: Math.round(pr.right)
      });
      p = p.parentElement;
    }
    const panner = anc.find(a => a.canPan);
    const clipper = anc.find(a => !a.userScrollable && a.scrollWidth > a.clientWidth + 2);

    let verdict = 'ok', reason = '', detail = {};

    if (!lastTh) { out.push({ headers: names, verdict: 'ok', reason: 'no thead th', tableBox: { l: Math.round(tr.left), r: Math.round(tr.right) } }); continue; }

    if (!panner) {
      const lastR0 = lastTh.getBoundingClientRect().right;
      if (lastR0 > V + 1) {
        verdict = 'UNREACHABLE';
        reason = `NO scrollable ancestor (incl. the table itself) can pan; last column "${names[names.length - 1]}" right edge ${Math.round(lastR0)} > viewport ${V}`;
        detail = { lastRight: Math.round(lastR0), clipper: clipper || null };
      } else {
        reason = 'fits, no clip';
      }
      out.push({ headers: names, tableBox: { l: Math.round(tr.left), r: Math.round(tr.right) }, panner: null, clipper: clipper || null, verdict, reason, detail });
      continue;
    }

    // scroll the panner to its end and read back
    const el = (() => {
      let q = table;
      while (q) {
        const cs = getComputedStyle(q);
        if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) return q;
        q = q.parentElement;
      }
      return null;
    })();
    const maxScroll = el.scrollWidth - el.clientWidth;
    const prevB = el.style.scrollBehavior, prevL = el.scrollLeft;
    el.style.scrollBehavior = 'auto';
    el.scrollLeft = maxScroll;
    const readBack = el.scrollLeft;
    const r = lastTh.getBoundingClientRect();

    const insideViewport = r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= V + 1;
    let hitOk = false, hitTag = null, hitCls = null, hitSelf = false;
    if (insideViewport) {
      const px = Math.min(V - 1, Math.max(0, r.right - 3));
      const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(px, py);
      hitOk = !!(hit && (hit === lastTh || lastTh.contains(hit)));
      hitSelf = hit === lastTh;
      hitTag = hit ? hit.tagName.toLowerCase() : null;
      hitCls = hit ? String(hit.className || '').slice(0, 44) : null;
    }
    detail = { pannerIsTable: panner.isSelf, maxScroll, readBack, scrollApplied: readBack >= maxScroll - 2, lastRightAfterScroll: Math.round(r.right), lastTopAfterScroll: Math.round(r.top), insideViewport, hitOk, hitSelf, hitTag, hitCls };
    el.scrollLeft = prevL;
    el.style.scrollBehavior = prevB;

    if (!detail.scrollApplied) {
      verdict = 'INCONCLUSIVE'; reason = `scroll did not apply (readBack=${readBack}, max=${maxScroll})`;
    } else if (!insideViewport) {
      verdict = 'INCONCLUSIVE'; reason = `header box outside viewport (top=${detail.lastTopAfterScroll})`;
    } else if (!hitOk) {
      verdict = 'UNREACHABLE';
      reason = `panner "${panner.cls}" scrolls to ${readBack}px but the last header "${names[names.length - 1]}" is still clipped/unreachable (right=${detail.lastRightAfterScroll}, hit=${hitTag} "${hitCls}")`;
    } else {
      reason = 'last column reachable at max scroll';
    }
    out.push({ headers: names, tableBox: { l: Math.round(tr.left), r: Math.round(tr.right) }, panner, clipper: clipper || null, verdict, reason, detail });
  }
  return out;
});

let defectRoutes = 0;
const allFindings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const nTables = await page.evaluate(() => document.querySelectorAll('table').length);
  const rows = [];
  for (let i = 0; i < nTables; i++) {
    await revealTable(i);
    await page.waitForTimeout(200);
    const r = await analyse();
    rows.push(...r);
  }
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  const incon = rows.filter(r => r.verdict === 'INCONCLUSIVE');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : incon.length ? 'INCONC ' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} defect=${bad.length} incon=${incon.length}`);
  for (const b of bad) {
    allFindings.push({ route, ...b });
    console.log(`     UNREACHABLE: tableBox=${JSON.stringify(b.tableBox)} headers=${JSON.stringify(b.headers)}`);
    console.log(`        panner : ${JSON.stringify(b.panner)}`);
    console.log(`        detail : ${JSON.stringify(b.detail)}`);
    console.log(`        reason : ${b.reason}`);
  }
  for (const b of incon) console.log(`     INCONCLUSIVE: ${b.reason} ${JSON.stringify(b.detail)}`);
}

console.log('\n=== POSITIVE CONTROL (inject an unreachable table; the probe MUST flag it) ===');
{
  await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const injected = await page.evaluate(() => {
    const src = document.querySelector('table');
    if (!src) return { error: 'no source table' };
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
    return { injected: true };
  });
  await page.waitForTimeout(300);
  const rows = await analyse();
  const pc = rows.find(r => r.tableBox && r.tableBox.l === 10);
  console.log(JSON.stringify({ injected, pcVerdict: pc ? pc.verdict : 'NOT-FOUND', pcReason: pc ? pc.reason : null }, null, 2));
  console.log(pc && pc.verdict === 'UNREACHABLE' ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');
}

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
console.log('SUMMARY ' + JSON.stringify(allFindings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
