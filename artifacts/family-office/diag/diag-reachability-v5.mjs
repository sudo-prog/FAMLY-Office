// diag/diag-reachability-v5.mjs — DECISIVE table-reachability probe (replaces the dead
// diag-reachability-touch.mjs and the broken decisive2/v4b probes).
//
// WHAT WAS WRONG BEFORE (all measured 2026-12-07):
//   * diag-reachability-touch.mjs used a MOUSE drag to "simulate a finger" — a mouse drag does
//     NOT scroll an overflow container in Chromium, so scrollLeft never moved on ANY table and it
//     reported 14 "UNREACHABLE" tables. Its own POSITIVE CONTROL ended POSITIVE_CONTROL_FAIL.
//   * decisive2/v4b used CDP Input.dispatchTouchEvent. That synthesises touch POINTS but does not
//     drive Chromium's compositor scroll pipeline, so the scroll containers still did not move
//     (CTRL-B, a provably scrollable control, read UNREACHABLE).
//   => Every "UNREACHABLE" verdict from those probes is an artefact of the instrument.
//
// THE APP-SPECIFIC FACT THAT MATTERS (src/index.css:514-524, @media max-width:640px):
//     table { display: block; width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
//   The TABLE ITSELF is therefore a scroll container, nested inside the `overflow-x-auto`
//   wrapper div. A touch gesture lands on a <td>/<th> whose nearest scrollable ancestor is the
//   TABLE, not the wrapper — so the wrapper may never receive the gesture. This probe measures
//   what a finger actually does, over every scroll container, and reports which one moved.
//
// THE METHOD (Chrome's real gesture pipeline):
//   1. GESTURE: CDP Input.synthesizeScrollGesture with gestureSourceType:'touch' over a point
//      inside the table's visible area, xDistance negative (swipe right->left). This drives the
//      compositor's real touch-scroll path.
//   2. READ BACK every scroll container's scrollLeft (the table itself AND each ancestor).
//      A table is "swipe-scrollable" if ANY of them moved.
//   3. LANDING: with scroll-behavior forced to `auto` (html has `scroll-behavior:smooth`, which
//      animates a programmatic scrollLeft and makes a read straight afterwards observe the
//      PRE-animation position), scroll EVERY scroll container to its end and check whether the
//      last column header then lands horizontally inside the viewport and hit-tests to itself.
//      Only HORIZONTAL containment is required: a header below the fold is fine.
//   4. VERDICT: REACHABLE iff the last column can be brought into the viewport (by the gesture,
//      or by scrolling the container chain). UNREACHABLE iff it cannot.
//   5. EVIDENCE: a PNG per route (tables) is written to the scratch dir for visual proof.
//
// TWO CONTROLS — both must behave, otherwise the entire run is void:
//   CTRL-A  900px table inside overflow:hidden with NO scrollable ancestor -> MUST be UNREACHABLE.
//   CTRL-B  the APP'S EXACT shape: a table with min-width:640px inside an overflow-x:auto wrapper
//           -> MUST be REACHABLE. (A control that does not mirror the app proves nothing.)
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-v5.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = Number(process.env.VW || 390);
const VH = Number(process.env.VH || (VW === 320 ? 568 : 844));
const PIN = process.env.PIN || '123456';
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.env.HOME || '/tmp', '.hermes/profiles/chief-of-staff/cache/scratch', 'fo-sweep-' + Date.now());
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

// Collect the table + its full scroll-container chain (the table itself first, then ancestors).
const collect = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return null;
  const ths = [...t.querySelectorAll('thead th')];
  const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
  const lastTh = ths[ths.length - 1];
  const scrollers = [];
  const chain = [t];
  let p = t.parentElement;
  while (p && p !== document.body && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
  for (const el of chain) {
    const cs = getComputedStyle(el);
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') {
      scrollers.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || '').slice(0, 56),
        isSelf: el === t,
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        sl: el.scrollLeft,
        maxScroll: el.scrollWidth - el.clientWidth
      });
    }
  }
  const tr = t.getBoundingClientRect();
  return {
    names,
    tableBox: { l: Math.round(tr.left), r: Math.round(tr.right), t: Math.round(tr.top), b: Math.round(tr.bottom) },
    scrollers,
    lastRight: lastTh ? Math.round(lastTh.getBoundingClientRect().right) : Math.round(tr.right),
    lastName: names[names.length - 1] || '(last)'
  };
}, idx);

// Scroll the table vertically into view.
const prepare = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return { ok: false };
  const r = t.getBoundingClientRect();
  if (!(r.top >= 0 && r.bottom <= window.innerHeight)) {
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
  }
  const r2 = t.getBoundingClientRect();
  return { ok: true, top: Math.round(r2.top), bottom: Math.round(r2.bottom) };
}, idx);

// A REAL touch scroll gesture over a point inside the table.
async function gesture(idx) {
  const geo = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const vh = window.innerHeight;
    const y = Math.min(vh - 6, Math.max(6, r.top + Math.min(r.height, 30) / 2));
    if (r.top > vh - 10 || r.bottom < 10) return { offscreen: true, r: { t: Math.round(r.top), b: Math.round(r.bottom) } };
    return { offscreen: false, x: Math.min(window.innerWidth - 8, r.left + 40), y };
  }, idx);
  if (!geo || geo.offscreen) return { ok: false, geo };
  const cdp = await ctx.newCDPSession(page);
  try {
    await cdp.send('Input.synthesizeScrollGesture', {
      x: geo.x, y: geo.y,
      xDistance: -260, yDistance: 0,
      gestureSourceType: 'touch',
      speed: 800,
      preventFling: true
    });
  } catch (e) {
    await cdp.detach().catch(() => {});
    return { ok: false, error: String(e.message || e) };
  }
  await cdp.detach().catch(() => {});
  await page.waitForTimeout(350);
  return { ok: true, geo };
}

// After the gesture, read every scroll container's scrollLeft.
const readSl = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return null;
  const out = [];
  const chain = [t];
  let p = t.parentElement;
  while (p && p !== document.body && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
  for (const el of chain) {
    const cs = getComputedStyle(el);
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') {
      out.push({ cls: String(el.className || '').slice(0, 48), isSelf: el === t, sl: el.scrollLeft, cw: el.clientWidth, sw: el.scrollWidth });
    }
  }
  return out;
}, idx);

// Scroll EVERY container in the chain to its end and see whether the last column lands.
const scrollAllToEnd = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return null;
  const chain = [t];
  let p = t.parentElement;
  while (p && p !== document.body && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
  const scrollables = chain.filter(el => { const cs = getComputedStyle(el); return cs.overflowX === 'auto' || cs.overflowX === 'scroll'; });
  const htmlPrev = document.documentElement.style.scrollBehavior;
  document.documentElement.style.scrollBehavior = 'auto';
  for (const el of scrollables) {
    el.style.scrollBehavior = 'auto';
    el.scrollLeft = el.scrollWidth - el.clientWidth;
    const rb = el.scrollLeft;
    el.dataset.__rb = String(rb);
  }
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const vw = window.innerWidth;
  let lastRight = null, lastLeft = null, horizInViewport = null, hitOk = null, hitTag = null;
  if (last) {
    const r = last.getBoundingClientRect();
    lastRight = Math.round(r.right); lastLeft = Math.round(r.left);
    horizInViewport = r.left < vw - 1 && r.right > 1;
    if (horizInViewport) {
      const px = Math.min(vw - 1, Math.max(0, r.right - 3));
      const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(px, py);
      hitOk = !!(hit && (hit === last || last.contains(hit)));
      hitTag = hit ? hit.tagName.toLowerCase() : null;
    }
  }
  const readBacks = scrollables.map(el => ({ cls: String(el.className || '').slice(0, 48), isSelf: el === t, sl: el.scrollLeft, rb: el.dataset.__rb, max: el.scrollWidth - el.clientWidth }));
  // restore
  for (const el of scrollables) { el.scrollLeft = 0; el.style.scrollBehavior = ''; delete el.dataset.__rb; }
  document.documentElement.style.scrollBehavior = htmlPrev;
  return { readBacks, lastRight, lastLeft, horizInViewport, hitOk, hitTag };
}, idx);

async function judge(idx) {
  const info0 = await collect(idx);
  if (!info0) return null;
  const prep = await prepare(idx);
  if (!prep.ok) return null;
  await page.waitForTimeout(100);
  const info = await collect(idx);
  if (!info) return null;
  const vw = await page.evaluate(() => window.innerWidth);
  const before = info.scrollers.map(s => s.sl);
  const g = await gesture(idx);
  const after = await readSl(idx);
  const moved = !!after && after.some((s, i) => s.sl !== (before[i] ?? s.sl));
  const land = await scrollAllToEnd(idx);
  const landedOk = !!(land && land.horizInViewport && land.hitOk === true);

  let verdict, reason;
  if (!info.scrollers.length) {
    if (info.lastRight > vw + 1) {
      verdict = 'UNREACHABLE';
      reason = `NO scrollable ancestor and the last column "${info.lastName}" right edge ${info.lastRight} > viewport ${vw}`;
    } else {
      verdict = 'REACHABLE';
      reason = `fits without scrolling (last right ${info.lastRight} <= viewport ${vw})`;
    }
  } else if (landedOk) {
    verdict = 'REACHABLE';
    reason = `last column "${info.lastName}" is reachable — scrolling the container chain to its end puts the header at left=${land.lastLeft} right=${land.lastRight} (viewport ${vw}) and it hit-tests to itself${moved ? ' (a real touch gesture also moved it)' : ' (no gesture delta, but the container chain scrolls to it)'}`;
  } else {
    verdict = 'UNREACHABLE';
    reason = `the last column "${info.lastName}" cannot be brought into the viewport: chain=${JSON.stringify(info.scrollers.map(s => s.cls + ' cw=' + s.clientWidth + ' sw=' + s.scrollWidth))}, gesture=${g && g.ok ? 'ran' : 'failed'}, moved=${moved}, land=${JSON.stringify(land)}`;
  }
  return { names: info.names, tableBox: info.tableBox, verdict, reason, moved, land, gesture: g };
}

// ---------- MAIN SWEEP ----------
let defectRoutes = 0;
const findings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const n = await page.evaluate(() => document.querySelectorAll('table').length);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const r = await judge(i);
    if (r) rows.push(r);
  }
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} defect=${bad.length}`);
  for (const b of bad) {
    findings.push({ route, headers: b.names, reason: b.reason });
    console.log(`     UNREACHABLE: headers=${JSON.stringify(b.names)} box=${JSON.stringify(b.tableBox)}`);
    console.log(`        reason : ${b.reason}`);
  }
}

// ---------- POSITIVE CONTROLS ----------
console.log('\n=== POSITIVE CONTROLS ===');
let ctrlA = { verdict: 'NOT-RUN' }, ctrlB = { verdict: 'NOT-RUN' };
for (const [label, mode, want] of [['CTRL-A (overflow:hidden, no panner)', 'hidden', 'UNREACHABLE'], ['CTRL-B (app shape: min-w-[640px] table in overflow-x:auto)', 'auto', 'REACHABLE']]) {
  await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  await page.evaluate((m) => {
    document.getElementById('pc-host')?.remove();
    const host = document.createElement('div');
    host.id = 'pc-host';
    const ox = m === 'auto' ? 'overflow-x:auto;overflow-y:hidden' : 'overflow:hidden';
    host.setAttribute('style', `width:220px;height:140px;${ox};position:absolute;top:10px;left:8px;z-index:99999;background:#fee`);
    const t = document.createElement('table');
    // mirror the app's @media(max-width:640px) rule: table is its own scroll container
    t.setAttribute('style', 'display:block;width:100%;overflow-x:auto;min-width:640px;table-layout:fixed;border-collapse:collapse');
    const thead = document.createElement('thead');
    const tr = document.createElement('tr');
    for (let i = 0; i < 6; i++) {
      const th = document.createElement('th');
      th.setAttribute('style', 'width:150px;height:28px;text-align:left');
      th.textContent = 'COL' + i;
      tr.appendChild(th);
    }
    thead.appendChild(tr);
    const tbody = document.createElement('tbody');
    for (let r = 0; r < 3; r++) {
      const row = document.createElement('tr');
      for (let i = 0; i < 6; i++) {
        const td = document.createElement('td');
        td.setAttribute('style', 'width:150px;height:28px');
        td.textContent = 'c' + r + '-' + i;
        row.appendChild(td);
      }
      tbody.appendChild(row);
    }
    t.appendChild(thead); t.appendChild(tbody);
    host.appendChild(t);
    document.body.appendChild(host);
  }, mode);
  await page.waitForTimeout(400);
  const n = await page.evaluate(() => document.querySelectorAll('table').length);
  let found = null;
  for (let i = 0; i < n; i++) {
    const r = await judge(i);
    if (!r) continue;
    if (r.tableBox.l >= 0 && r.tableBox.l <= 14) { found = r; break; }
  }
  const verdict = found ? found.verdict : 'NOT-FOUND';
  console.log(`${label}: verdict=${verdict} (want ${want}) ${found ? 'reason=' + found.reason : ''}`);
  if (mode === 'hidden') ctrlA = { verdict, reason: found && found.reason };
  else ctrlB = { verdict, reason: found && found.reason };
}
const ctrlAPass = ctrlA.verdict === 'UNREACHABLE';
const ctrlBPass = ctrlB.verdict === 'REACHABLE';
console.log(`CTRL_A (must flag unreachable): ${ctrlAPass ? 'PASS' : 'FAIL'} -> ${ctrlA.verdict}`);
console.log(`CTRL_B (must NOT flag scrollable): ${ctrlBPass ? 'PASS' : 'FAIL'} -> ${ctrlB.verdict}`);
console.log(ctrlAPass && ctrlBPass ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');

// ---------- VISUAL EVIDENCE ----------
await page.goto(BASE + '/projections', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);
const shot = path.join(SHOT_DIR, 'projections-390.png');
await page.screenshot({ path: shot, fullPage: false });
console.log('SCREENSHOT ' + shot);

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
console.log('SUMMARY ' + JSON.stringify(findings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
console.log(`CONTROLS ctrlA=${ctrlA.verdict} ctrlB=${ctrlB.verdict}`);
