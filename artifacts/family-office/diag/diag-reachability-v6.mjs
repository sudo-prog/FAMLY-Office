// diag/diag-reachability-v6.mjs — DECISIVE table-reachability probe (replaces the dead
// diag-reachability-touch.mjs and the broken decisive2 / v4b / v5 probes).
//
// WHAT WAS WRONG BEFORE (all measured 2026-12-07, all INSTRUMENT bugs, not app bugs):
//   * diag-reachability-touch.mjs used a MOUSE drag to "simulate a finger" — a mouse drag does
//     NOT scroll an overflow container in Chromium, so scrollLeft never moved on ANY table and it
//     reported 14 "UNREACHABLE" tables. Its own POSITIVE CONTROL ended POSITIVE_CONTROL_FAIL.
//   * decisive2 / v4b used CDP Input.dispatchTouchEvent. That synthesises touch POINTS but does not
//     drive Chromium's compositor scroll pipeline, so the scroll containers still did not move.
//   * v5 fixed the gesture (Input.synthesizeScrollGesture) but kept a bad LANDING test: it
//     hit-tested the header's right edge with the Y coordinate CLAMPED into the viewport, so for a
//     header that was merely BELOW THE FOLD the hit resolved to whatever element happened to be
//     at that Y (measured: hitTag "h1", "div") and the column was wrongly called UNREACHABLE.
//     A table scrolled to its end had its last column at x=-19..53 — plainly on screen.
//   => Every "UNREACHABLE" verdict from those probes was an artefact of the instrument.
//
// THE QUESTION: "Can a user on a phone reach the RIGHTMOST column of every table?"
//
// THE TEST:
//   1. CHAIN — collect every scroll container (overflow-x:auto|scroll) from the table itself up
//      to (but not including) <body>/<html>. The walk stops there, so a root clip cannot mask
//      anything. (src/index.css:514-524 makes the TABLE itself a scroll container at <=640px,
//      nested inside the `overflow-x-auto` wrapper div — both must be considered.)
//   2. SCROLL — with scroll-behavior forced to `auto` (html has `scroll-behavior:smooth`, which
//      animates a programmatic scrollLeft and makes a read straight afterwards observe the
//      PRE-animation position), scroll EVERY container in the chain to its end and READ BACK.
//   3. LANDING — after that, the last column header must be horizontally inside the viewport.
//      Only HORIZONTAL containment is required: a header below the fold is fine — the user
//      scrolls down to it. When the header IS vertically visible, elementFromPoint at its right
//      edge must resolve to the header itself (or a descendant), i.e. the pixels the user aims at
//      are the header. (The vertical clamp that broke v5 is gone.)
//   4. GESTURE (evidence, not the verdict) — a real touch scroll gesture is attempted over the
//      table; whether the compositor moves a container is RECORDED so the report can say whether
//      the swipe itself works.
//   5. VERDICT — REACHABLE iff the last column can be brought into the viewport; UNREACHABLE iff
//      it cannot.
//
// TWO CONTROLS — both must behave, otherwise the entire run is void:
//   CTRL-A  a wide table with NO scrollable ancestor at all, inside overflow:hidden
//           -> MUST be UNREACHABLE.
//   CTRL-B  the APP'S EXACT shape (table{display:block;overflow-x:auto;min-width:640px} inside an
//           overflow-x:auto wrapper) -> MUST be REACHABLE.
//           CTRL-A deliberately does NOT use the app's table rule (a table that is itself a scroll
//           container is scrollable, so it would not be a control for "unreachable" at all).
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-v6.mjs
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

// Scroll EVERY container in the chain to its end, read back, and measure where the last column lands.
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
  }
  const readBacks = scrollables.map(el => ({ cls: String(el.className || '').slice(0, 48), isSelf: el === t, sl: el.scrollLeft, max: el.scrollWidth - el.clientWidth }));
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const vw = window.innerWidth, vh = window.innerHeight;
  let lastRight = null, lastLeft = null, horizInViewport = null, verticallyVisible = null, hitOk = null, hitTag = null;
  if (last) {
    const r = last.getBoundingClientRect();
    lastRight = Math.round(r.right); lastLeft = Math.round(r.left);
    horizInViewport = r.left < vw - 1 && r.right > 1;
    verticallyVisible = r.top >= 0 && r.bottom <= vh;
    // Hit-test ONLY when the header is actually on screen vertically — otherwise the hit lands
    // on an unrelated element at that Y (this was the v5 bug).
    if (horizInViewport && verticallyVisible) {
      const px = Math.min(vw - 1, Math.max(0, r.right - 3));
      const py = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(px, py);
      hitOk = !!(hit && (hit === last || last.contains(hit)));
      hitTag = hit ? hit.tagName.toLowerCase() : null;
    }
  }
  for (const el of scrollables) { el.scrollLeft = 0; el.style.scrollBehavior = ''; }
  document.documentElement.style.scrollBehavior = htmlPrev;
  return { readBacks, lastRight, lastLeft, horizInViewport, verticallyVisible, hitOk, hitTag, anyScrolled: readBacks.some(r => r.max > 0 && r.sl >= r.max - 2) };
}, idx);

// A REAL touch scroll gesture over a point inside the table (evidence only).
async function gesture(idx) {
  const geo = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const vh = window.innerHeight;
    if (r.top > vh - 10 || r.bottom < 10) return { offscreen: true };
    const y = Math.min(vh - 6, Math.max(6, r.top + Math.min(r.height, 30) / 2));
    return { offscreen: false, x: Math.min(window.innerWidth - 8, r.left + 40), y };
  }, idx);
  if (!geo || geo.offscreen) return { ok: false, why: 'table not vertically on screen' };
  const before = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    const chain = [t];
    let p = t.parentElement;
    while (p && p !== document.body && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
    return chain.filter(el => { const cs = getComputedStyle(el); return cs.overflowX === 'auto' || cs.overflowX === 'scroll'; }).map(el => el.scrollLeft);
  }, idx);
  const cdp = await ctx.newCDPSession(page);
  let err = null;
  try {
    await cdp.send('Input.synthesizeScrollGesture', { x: geo.x, y: geo.y, xDistance: -240, yDistance: 0, gestureSourceType: 'touch', speed: 1200, preventFling: true });
  } catch (e) { err = String(e.message || e); }
  await cdp.detach().catch(() => {});
  await page.waitForTimeout(400);
  const after = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    const chain = [t];
    let p = t.parentElement;
    while (p && p !== document.body && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
    return chain.filter(el => { const cs = getComputedStyle(el); return cs.overflowX === 'auto' || cs.overflowX === 'scroll'; }).map(el => el.scrollLeft);
  }, idx);
  const moved = !!after && after.some((v, i) => v !== (before[i] ?? v));
  return { ok: !err, err, moved, before, after };
}

async function judge(idx) {
  const info0 = await collect(idx);
  if (!info0) return null;
  const prep = await prepare(idx);
  if (!prep.ok) return null;
  await page.waitForTimeout(100);
  const info = await collect(idx);
  if (!info) return null;
  const vw = await page.evaluate(() => window.innerWidth);
  const g = await gesture(idx);
  const land = await scrollAllToEnd(idx);
  const lastName = info.lastName;

  let verdict, reason;
  const scrollable = info.scrollers.some(s => s.maxScroll > 0);
  if (!scrollable) {
    if (info.lastRight > vw + 1) {
      verdict = 'UNREACHABLE';
      reason = `NO scrollable ancestor (overflow-x:auto|scroll) and the last column "${lastName}" right edge ${info.lastRight} > viewport ${vw} — the column cannot be reached by any gesture`;
    } else {
      verdict = 'REACHABLE';
      reason = `fits without scrolling (last right ${info.lastRight} <= viewport ${vw})`;
    }
  } else if (land && land.anyScrolled && land.horizInViewport && (land.hitOk === true || land.verticallyVisible === false)) {
    verdict = 'REACHABLE';
    reason = `last column "${lastName}" reachable — scrolling the container chain to its end puts the header at x=${land.lastLeft}..${land.lastRight} (viewport ${vw}); ${land.verticallyVisible ? 'hit-tests to itself' : 'vertically below the fold (user scrolls down to it)'} [gesture moved: ${g && g.moved}]`;
  } else {
    verdict = 'UNREACHABLE';
    reason = `the last column "${lastName}" cannot be brought into the viewport: chain=${JSON.stringify(info.scrollers.map(s => s.cls + ' cw=' + s.clientWidth + ' sw=' + s.scrollWidth + ' max=' + s.maxScroll))}, land=${JSON.stringify(land)}, gesture=${JSON.stringify(g)}`;
  }
  return { names: info.names, tableBox: info.tableBox, verdict, reason, land, gesture: g };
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
for (const [label, mode, want] of [['CTRL-A (no scrollable ancestor, overflow:hidden)', 'hidden', 'UNREACHABLE'], ['CTRL-B (app shape: min-w-[640px] table in overflow-x:auto)', 'auto', 'REACHABLE']]) {
  await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  await page.evaluate((m) => {
    document.getElementById('pc-host')?.remove();
    const host = document.createElement('div');
    host.id = 'pc-host';
    const ox = m === 'auto' ? 'overflow-x:auto;overflow-y:hidden' : 'overflow:hidden';
    host.setAttribute('style', `width:220px;height:140px;${ox};position:absolute;top:10px;left:8px;z-index:99999;background:#fee`);
    const t = document.createElement('table');
    if (m === 'auto') {
      // the app's exact shape at <=640px (src/index.css:514-524) — the table IS a scroll container
      t.setAttribute('style', 'display:block;width:100%;overflow-x:auto;min-width:640px;table-layout:fixed;border-collapse:collapse');
    } else {
      // no scrollable ancestor anywhere -> a genuine "unreachable" control
      t.setAttribute('style', 'width:900px;table-layout:fixed;border-collapse:collapse');
    }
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
for (const r of ['/projections', '/admin/audit-log', '/estate']) {
  await page.goto(BASE + r, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2500);
  const name = 'v6-' + r.replace(/\//g, '_') + '-' + VW + '.png';
  const shot = path.join(SHOT_DIR, name);
  await page.screenshot({ path: shot, fullPage: false });
  console.log('SCREENSHOT ' + shot);
}

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
console.log('SUMMARY ' + JSON.stringify(findings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
console.log(`CONTROLS ctrlA=${ctrlA.verdict} ctrlB=${ctrlB.verdict}`);
