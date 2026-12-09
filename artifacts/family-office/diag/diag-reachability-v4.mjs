// diag/diag-reachability-v4.mjs — DECISIVE table-reachability probe.
//
// FOUR earlier probes were invalid; this one fixes every defect they had:
//   v1 (final):    hit-tested a CLAMPED viewport coordinate -> false UNREACHABLE on
//                  tables below the fold.
//   v2:           ancestor-only scroller search + window-level scrollIntoView, but the
//                  app scrolls inside `flex-1 overflow-y-auto` -> INCONCLUSIVE everywhere.
//   v3:           included the table as a panner, but its POSITIVE CONTROL FAILED
//                  (the injected clone inherited the app's `table{display:block;width:100%}`
//                  mobile CSS, so it was not actually unscrollable) -> whole run void.
//   touch:        used page.mouse drag, which does NOT scroll an overflow container, and
//                  searched ancestors only -> "drag moved nothing" on EVERY table.
//
// v4 rules:
//   1. Panner candidates = the TABLE ITSELF + every ancestor. (src/index.css:514-524 makes
//      `table` a scroll container at <=640px: display:block; width:100%; overflow-x:auto.)
//   2. Pannability is PROVEN, not assumed: set scrollLeft to max with scroll-behavior:auto,
//      READ BACK, and require readBack > 0.
//   3. A genuine touch gesture is dispatched through CDP (Input.dispatchTouchEvent) —
//      the same event path a finger uses — and the scrollLeft read-back proves it worked.
//   4. After the scroll, the last column header must be hit-testable via elementFromPoint
//      at its OWN box.
//   5. POSITIVE CONTROL: inject a table with INLINE `display:table;width:900px;overflow:visible`
//      inside `overflow:hidden` — inline styles beat the app's mobile `table{}` rule, so the
//      injected table provably has NO scroller. The probe MUST flag it, else the run is void.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-v4.mjs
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
const cdp = await ctx.newCDPSession(page);

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(900);

const dismissOverlays = () => page.evaluate(() => {
  for (const sel of ['[role="dialog"]', '[data-radix-popper-content-wrapper]']) {
    for (const el of document.querySelectorAll(sel)) {
      const btn = [...el.querySelectorAll('button')].find(b => /skip|close|got it|next|done|start|begin/i.test(b.textContent || '') || /^x$/i.test((b.getAttribute('aria-label') || '').trim()));
      if (btn) { try { btn.click(); } catch {} } else { try { el.remove(); } catch {} }
    }
  }
  document.body.style.pointerEvents = '';
  document.body.removeAttribute('data-scroll-locked');
});
await dismissOverlays();
await page.waitForTimeout(300);

// Collect candidate scrollers for a table (table itself + ancestors) and prove pannability.
const probeTable = (idx) => page.evaluate((i) => {
  const V = window.innerWidth;
  const t = document.querySelectorAll('table')[i];
  if (!t) return { ok: false };
  const ths = [...t.querySelectorAll('thead th')];
  const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
  const last = ths[ths.length - 1];
  const tr = t.getBoundingClientRect();
  const cs = getComputedStyle(t);

  if (cs.display === 'none' || tr.width <= 0 || tr.height <= 0) {
    return { ok: true, verdict: 'skipped', reason: `invisible (display=${cs.display}, ${Math.round(tr.width)}x${Math.round(tr.height)})`, names };
  }
  if (!last) return { ok: true, verdict: 'ok', reason: 'no thead th', names };

  // reveal vertically inside the real overflow-y ancestor
  let r = t.getBoundingClientRect();
  if (!(r.top >= 0 && r.bottom <= window.innerHeight)) {
    let p = t.parentElement, scroller = null;
    while (p) {
      const c2 = getComputedStyle(p);
      if ((c2.overflowY === 'auto' || c2.overflowY === 'scroll') && p.scrollHeight > p.clientHeight + 2) { scroller = p; break; }
      p = p.parentElement;
    }
    if (scroller) {
      const sr = scroller.getBoundingClientRect();
      scroller.scrollTop += (r.top + r.height / 2) - (sr.top + sr.height / 2);
    } else {
      window.scrollBy(0, r.top - window.innerHeight / 3);
    }
    r = t.getBoundingClientRect();
  }

  // candidate panners: the table itself + ancestors
  const cands = [];
  let p = t;
  while (p && cands.length < 12) {
    const c2 = getComputedStyle(p);
    if (c2.overflowX === 'auto' || c2.overflowX === 'scroll') {
      cands.push({ el: p, cls: String(p.className || '').slice(0, 50), isSelf: p === t, cw: p.clientWidth, sw: p.scrollWidth });
    }
    p = p.parentElement;
  }

  const beforeLeft = Math.round(last.getBoundingClientRect().left);
  const beforeRight = Math.round(last.getBoundingClientRect().right);

  // prove pannability on each candidate
  let chosen = null, proven = null;
  for (const c of cands) {
    const prevB = c.el.style.scrollBehavior, prevL = c.el.scrollLeft;
    c.el.style.scrollBehavior = 'auto';
    c.el.scrollLeft = c.el.scrollWidth - c.el.clientWidth;
    const rb = c.el.scrollLeft;
    const moved = rb > 0;
    c.el.scrollLeft = prevL;
    c.el.style.scrollBehavior = prevB;
    if (moved) { chosen = c; proven = { cls: c.cls, isSelf: c.isSelf, cw: c.cw, sw: c.sw, readBack: rb }; break; }
  }

  const lastR0 = last.getBoundingClientRect().right;
  if (!chosen) {
    const off = lastR0 > V + 1;
    return {
      ok: true, verdict: off ? 'UNREACHABLE' : 'ok', names,
      reason: off
        ? `NO pannable container (table or ancestor); last column "${names[names.length - 1]}" right edge ${Math.round(lastR0)} > viewport ${V}`
        : 'fits without scrolling',
      cands: cands.map(c => ({ cls: c.cls, isSelf: c.isSelf, cw: c.cw, sw: c.sw })),
      beforeLeft, beforeRight
    };
  }

  // scroll the proven panner to the end and hit-test the last header's OWN box
  const el = chosen.el;
  const prevB = el.style.scrollBehavior, prevL = el.scrollLeft;
  el.style.scrollBehavior = 'auto';
  el.scrollLeft = el.scrollWidth - el.clientWidth;
  const readBack = el.scrollLeft;
  const lr = last.getBoundingClientRect();
  const inside = lr.top >= 0 && lr.bottom <= window.innerHeight && lr.left >= 0 && lr.right <= V + 1;
  let hitOk = null, hitTag = null, hitCls = null;
  if (inside) {
    const px = Math.min(V - 1, Math.max(0, lr.right - 3));
    const py = Math.min(window.innerHeight - 1, Math.max(0, lr.top + lr.height / 2));
    const hit = document.elementFromPoint(px, py);
    hitOk = !!(hit && (hit === last || last.contains(hit)));
    hitTag = hit ? hit.tagName.toLowerCase() : null;
    hitCls = hit ? String(hit.className || '').slice(0, 46) : null;
  }
  const afterLeft = Math.round(lr.left), afterRight = Math.round(lr.right);
  const shifted = afterLeft !== beforeLeft;
  el.scrollLeft = prevL;
  el.style.scrollBehavior = prevB;

  let verdict = 'ok', reason = '';
  if (readBack <= 0) { verdict = 'INCONCLUSIVE'; reason = 'panner read-back 0'; }
  else if (!inside) { verdict = 'INCONCLUSIVE'; reason = `header box outside viewport (top=${Math.round(lr.top)})`; }
  else if (!hitOk) { verdict = 'UNREACHABLE'; reason = `panner "${chosen.cls}" scrolls ${readBack}px but the last header "${names[names.length - 1]}" is still clipped/unreachable (right=${afterRight}, hit=${hitTag} "${hitCls}")`; }
  else reason = `reachable: last column hit-testable after ${readBack}px scroll (right=${afterRight})`;

  return { ok: true, verdict, reason, names, proven, beforeLeft, beforeRight, afterLeft, afterRight, readBack, shifted, inside, hitOk, hitTag, hitCls, tableBox: { l: Math.round(tr.left), r: Math.round(tr.right) } };
}, idx);

// A genuine touch drag via CDP (the same event path a finger uses).
async function touchDragTable(idx) {
  const geo = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const y = Math.min(window.innerHeight - 3, Math.max(3, r.top + Math.min(r.height, 40) / 2));
    return { x1: Math.min(window.innerWidth - 6, r.left + 40), x2: 6, y };
  }, idx);
  if (!geo) return null;
  const before = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    let p = t, out = [];
    while (p) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') out.push(p.scrollLeft);
      p = p.parentElement;
    }
    return out;
  }, idx);
  const tp = (x) => [{ x, y: geo.y, radiusX: 12, radiusY: 12, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(geo.x1) });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(geo.x1 + (geo.x2 - geo.x1) * (i / 10)) });
    await page.waitForTimeout(18);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(250);
  const after = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    let p = t, out = [];
    while (p) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') out.push(p.scrollLeft);
      p = p.parentElement;
    }
    return out;
  }, idx);
  const moved = before.some((v, i) => after[i] !== undefined && after[i] !== v);
  return { moved, before, after };
}

let defectRoutes = 0;
const findings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  await dismissOverlays();
  const nTables = await page.evaluate(() => document.querySelectorAll('table').length);
  const rows = [];
  for (let i = 0; i < nTables; i++) {
    const res = await probeTable(i);
    if (!res.ok) continue;
    if (res.verdict === 'skipped') { rows.push(res); continue; }
    // prove a finger can do it too
    const drag = await touchDragTable(i);
    if (res.verdict === 'ok' && drag && !drag.moved) {
      // programmatic scroll worked but a touch drag did not -> suspicious, report as inconclusive
      res.verdict = 'INCONCLUSIVE';
      res.reason = `programmatic scroll worked but the CDP touch drag did not move any scroller (before=${JSON.stringify(drag.before)} after=${JSON.stringify(drag.after)})`;
    }
    res.drag = drag;
    rows.push(res);
  }
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  const incon = rows.filter(r => r.verdict === 'INCONCLUSIVE');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : incon.length ? 'INCONC ' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} defect=${bad.length} incon=${incon.length}`);
  for (const b of bad) {
    findings.push({ route, headers: b.names, reason: b.reason });
    console.log(`     UNREACHABLE: headers=${JSON.stringify(b.names)} box=${JSON.stringify(b.tableBox)}`);
    console.log(`        proven : ${JSON.stringify(b.proven)} cands=${JSON.stringify(b.cands)}`);
    console.log(`        before : L=${b.beforeLeft} R=${b.beforeRight}  after: L=${b.afterLeft} R=${b.afterRight} readBack=${b.readBack}`);
    console.log(`        reason : ${b.reason}`);
  }
  for (const b of incon) console.log(`     INCONCLUSIVE: ${b.reason}`);
}

console.log('\n=== POSITIVE CONTROL (inject a provably unscrollable table; the probe MUST flag it) ===');
{
  await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const injected = await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'pc-host';
    // overflow:hidden => clips; no scrollable ancestor
    host.setAttribute('style', 'width:200px;height:120px;overflow:hidden;position:absolute;top:10px;left:10px;z-index:99999;background:#fee');
    const t = document.createElement('table');
    // INLINE styles beat the app's mobile `table{display:block;width:100%;overflow-x:auto}` rule,
    // so this table is display:table / width:900px / overflow:visible => provably NOT scrollable.
    t.setAttribute('style', 'display:table;width:900px;overflow:visible');
    // built with createElement/textContent (no innerHTML) — static fixture, no untrusted input
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    for (const label of ['A', 'Z']) { const th = document.createElement('th'); th.textContent = label; htr.appendChild(th); }
    thead.appendChild(htr);
    const tbody = document.createElement('tbody');
    const btr = document.createElement('tr');
    for (const label of ['1', '2']) { const td = document.createElement('td'); td.textContent = label; btr.appendChild(td); }
    tbody.appendChild(btr);
    t.appendChild(thead);
    t.appendChild(tbody);
    host.appendChild(t);
    document.body.appendChild(host);
    return { injected: true };
  });
  await page.waitForTimeout(300);
  const nTables = await page.evaluate(() => document.querySelectorAll('table').length);
  let pc = null;
  for (let i = 0; i < nTables; i++) {
    const res = await probeTable(i);
    if (res && res.tableBox && res.tableBox.l >= 8 && res.tableBox.l <= 12) { pc = res; break; }
  }
  console.log(JSON.stringify({ injected, pcVerdict: pc ? pc.verdict : 'NOT-FOUND', pcReason: pc ? pc.reason : null, pcProven: pc ? pc.proven : null, pcCands: pc ? pc.cands : null }, null, 2));
  console.log(pc && pc.verdict === 'UNREACHABLE' ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');
}

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
console.log('SUMMARY ' + JSON.stringify(findings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
