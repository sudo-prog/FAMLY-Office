// diag/diag-reachability-v4b.mjs — DECISIVE table-reachability probe (replaces the dead
// diag-reachability-touch.mjs and the broken diag-reachability-decisive2.mjs).
//
// DEAD PROBES THIS REPLACES (both measured on 2026-12-07):
//   * diag-reachability-touch.mjs — used a MOUSE drag to "simulate a finger". A mouse drag does
//     NOT scroll an overflow container in Chromium, so scrollLeft never moved on ANY table
//     (including obviously scrollable ones) and it reported 14 "UNREACHABLE" tables. Its own
//     POSITIVE CONTROL ended POSITIVE_CONTROL_FAIL. Its verdict text also contradicted its own
//     data (printed `no pannable ancestor: {...canPan:true}`).
//   * diag-reachability-decisive2.mjs — my own first rewrite; both controls came back INVERTED
//     (ctrlA=REACHABLE, ctrlB=UNREACHABLE) because (a) the reachability test wrongly required
//     VERTICAL containment (`r.top >= 0 && r.bottom <= innerHeight`) for a header that is simply
//     below the fold, and (b) the injected control clone carried `display:block`, which destroys
//     table layout so the control's last <th> collapsed inside the viewport.
//   A probe whose controls fail has no authority to call anything a defect.
//
// THE QUESTION THIS PROBE ANSWERS:
//   "Can a user on a phone reach the RIGHTMOST column of every table?"
//
// THE TEST (all three must hold for REACHABLE):
//   1. PANNER — the nearest ancestor with overflow-x:auto|scroll AND scrollWidth > clientWidth+2
//      (the ancestor walk STOPS at <body>/<html>, so a root clip cannot mask anything).
//   2. TOUCH — a REAL finger swipe (CDP Input.dispatchTouchEvent: touchStart/touchMove*/touchEnd)
//      over the table actually moves that panner's scrollLeft. A panner that a finger cannot move
//      is unreachable by a finger, whatever the CSS says.
//   3. LANDING — after scrolling the panner to its end (scroll-behavior forced to `auto`, because
//      `html { scroll-behavior: smooth }` animates a programmatic scrollLeft and a read taken
//      straight afterwards observes the PRE-animation position), the last column header's box
//      lies INSIDE the panner's visible box, and elementFromPoint at its right edge resolves to
//      the header itself (or a descendant) — i.e. the pixels a user aims at are the header.
//      Only HORIZONTAL containment is required: a header below the fold is fine, the user scrolls
//      down. (This is the bug that inverted decisive2's controls.)
//
// TWO CONTROLS — both must behave, otherwise the entire run is void:
//   CTRL-A  900px table inside overflow:hidden with NO scrollable ancestor -> MUST be UNREACHABLE.
//   CTRL-B  900px table inside overflow-x:auto                              -> MUST be REACHABLE.
//           (A probe that flags both is blind to the difference; one that flags neither is dead.)
//   The control table is SYNTHETIC (explicit wide columns) so its last <th> really is off-screen
//   and its layout does not depend on cloning the app's table.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-v4b.mjs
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

// Dismiss overlays (onboarding tour / command palette) that swallow pointer events.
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

// Analyse every table: nearest scrollable ancestor (panner) + nearest clipping ancestor.
const analyse = () => page.evaluate(() => {
  const V = window.innerWidth;
  const out = [];
  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
    const lastTh = ths[ths.length - 1];
    const tr = table.getBoundingClientRect();
    let panner = null, clipper = null;
    let p = table.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      const scrollable = (cs.overflowX === 'auto' || cs.overflowX === 'scroll');
      const clipped = (cs.overflowX === 'hidden' || cs.overflowX === 'clip');
      if (scrollable && p.scrollWidth > p.clientWidth + 2 && !panner) {
        const pr = p.getBoundingClientRect();
        panner = { tag: p.tagName.toLowerCase(), cls: String(p.className || '').slice(0, 56), overflowX: cs.overflowX, clientWidth: p.clientWidth, scrollWidth: p.scrollWidth, maxScroll: p.scrollWidth - p.clientWidth, boxL: Math.round(pr.left), boxR: Math.round(pr.right) };
      }
      if (clipped && p.scrollWidth > p.clientWidth + 2 && !clipper) {
        clipper = { tag: p.tagName.toLowerCase(), cls: String(p.className || '').slice(0, 56), clientWidth: p.clientWidth, scrollWidth: p.scrollWidth };
      }
      p = p.parentElement;
    }
    const lastR0 = lastTh ? lastTh.getBoundingClientRect().right : tr.right;
    out.push({
      names,
      tableBox: { l: Math.round(tr.left), r: Math.round(tr.right), t: Math.round(tr.top), b: Math.round(tr.bottom) },
      panner, clipper,
      lastRight: Math.round(lastR0),
      hasTh: !!lastTh
    });
  }
  return out;
});

// Scroll the table into view vertically so the swipe lands on it.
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

// METHOD 1 — a REAL finger swipe over the table (CDP touch events). Returns the scrollLeft delta.
async function touchSwipe(idx) {
  const geo = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    if (!t) return null;
    let p = t.parentElement, el = null;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) { el = p; break; }
      p = p.parentElement;
    }
    if (!el) return { panner: false };
    const tr = t.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    // the swipe must land on the table's visible area, inside the panner
    const top = Math.max(tr.top, er.top);
    const bottom = Math.min(tr.bottom, er.bottom);
    if (bottom - top < 6) return { panner: true, noArea: true };
    const y = top + Math.min(20, (bottom - top) / 2);
    const x1 = Math.min(er.right - 8, window.innerWidth - 6);
    const x2 = Math.max(2, er.left + 8);
    return { panner: true, y, x1, x2, sl0: el.scrollLeft, cw: el.clientWidth, sw: el.scrollWidth };
  }, idx);
  if (!geo || !geo.panner) return geo ? { panner: false } : null;
  if (geo.noArea) return { panner: true, moved: false, note: 'table not visible inside the panner' };
  const cdp = await ctx.newCDPSession(page);
  const pt = (x) => [{ x, y: geo.y, radiusX: 6, radiusY: 6, force: 1, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(geo.x1) });
  const steps = 10;
  for (let s = 1; s <= steps; s++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(geo.x1 + (geo.x2 - geo.x1) * (s / steps)) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(350);
  const sl = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    let p = t.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) return p.scrollLeft;
      p = p.parentElement;
    }
    return null;
  }, idx);
  await cdp.detach().catch(() => {});
  return { panner: true, moved: sl !== null && sl > geo.sl0 + 2, sl0: geo.sl0, sl1: sl, cw: geo.cw, sw: geo.sw };
}

// METHOD 2 — scroll the panner to its end (smooth disabled) and check where the last column lands.
const scrollToEnd = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return null;
  let el = null;
  let p = t.parentElement;
  while (p && p !== document.body && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) { el = p; break; }
    p = p.parentElement;
  }
  if (!el) return { panner: false };
  const maxScroll = el.scrollWidth - el.clientWidth;
  const prevB = el.style.scrollBehavior;
  const htmlPrev = document.documentElement.style.scrollBehavior;
  el.style.scrollBehavior = 'auto';
  document.documentElement.style.scrollBehavior = 'auto';
  el.scrollLeft = maxScroll;
  const readBack = el.scrollLeft;
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const er = el.getBoundingClientRect();
  let hitOk = null, hitTag = null, lastRight = null, lastLeft = null, horizInside = null;
  if (last) {
    const r = last.getBoundingClientRect();
    lastRight = Math.round(r.right); lastLeft = Math.round(r.left);
    // HORIZONTAL containment only — a header below the fold is still reachable.
    horizInside = r.left >= er.left - 1 && r.right <= er.right + 1;
    if (horizInside) {
      const px = Math.min(window.innerWidth - 1, Math.max(0, r.right - 3));
      const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(px, py);
      hitOk = !!(hit && (hit === last || last.contains(hit)));
      hitTag = hit ? hit.tagName.toLowerCase() : null;
    }
  }
  const applied = readBack >= maxScroll - 2;
  el.scrollLeft = 0; el.style.scrollBehavior = prevB; document.documentElement.style.scrollBehavior = htmlPrev;
  return { panner: true, maxScroll, readBack, applied, moved: readBack > 2, lastRight, lastLeft, horizInside, hitOk, hitTag, pannerBox: { l: Math.round(er.left), r: Math.round(er.right) } };
}, idx);

// Inject a SYNTHETIC control table (explicit wide columns) with a chosen ancestor overflow mode.
async function injectControl(mode) {
  await page.evaluate((m) => {
    document.getElementById('pc-host')?.remove();
    const host = document.createElement('div');
    host.id = 'pc-host';
    const ox = m === 'auto' ? 'overflow-x:auto;overflow-y:hidden' : 'overflow:hidden';
    host.setAttribute('style', `width:220px;height:140px;${ox};position:absolute;top:10px;left:8px;z-index:99999;background:#fee`);
    const t = document.createElement('table');
    t.setAttribute('style', 'width:900px;table-layout:fixed;border-collapse:collapse');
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
}

async function judge(idx) {
  const prep = await prepare(idx);
  if (!prep.ok) return null;
  await page.waitForTimeout(120);
  const info = (await analyse())[idx];
  if (!info) return null;
  const vw = await page.evaluate(() => window.innerWidth);
  const lastName = info.names[info.names.length - 1] || '(last)';
  let verdict, reason;

  if (!info.panner) {
    if (info.lastRight > vw + 1) {
      verdict = 'UNREACHABLE';
      reason = `NO scrollable ancestor and the last column "${lastName}" right edge ${info.lastRight} > viewport ${vw}${info.clipper ? `; clipped by "${info.clipper.cls}" (cw=${info.clipper.clientWidth} sw=${info.clipper.scrollWidth})` : ''}`;
    } else {
      verdict = 'REACHABLE';
      reason = `fits without scrolling (last right ${info.lastRight} <= viewport ${vw})`;
    }
    return { names: info.names, tableBox: info.tableBox, panner: null, clipper: info.clipper, verdict, reason };
  }

  const swipe = await touchSwipe(idx);
  const land = await scrollToEnd(idx);
  const touchMoved = !!(swipe && swipe.moved);
  const landMoved = !!(land && land.applied && land.moved);
  const landedOk = !!(land && land.horizInside && land.hitOk === true);

  if (touchMoved && landMoved && landedOk) {
    verdict = 'REACHABLE';
    reason = `last column "${lastName}" reachable: a real finger swipe moved the scroller (scrollLeft ${swipe.sl0}->${swipe.sl1}) and at max scroll the header sits inside the panner's box (left=${land.lastLeft} right=${land.lastRight} vs panner ${JSON.stringify(land.pannerBox)}) and hit-tests to itself`;
  } else if (!touchMoved) {
    verdict = 'UNREACHABLE';
    reason = `a pannable ancestor exists ("${info.panner.cls}" cw=${info.panner.clientWidth} sw=${info.panner.scrollWidth}) but a REAL finger swipe did not move it (scrollLeft ${swipe && swipe.sl0}->${swipe && swipe.sl1}; note=${swipe && swipe.note})`;
  } else if (!landedOk) {
    verdict = 'UNREACHABLE';
    reason = `the scroller MOVED but the last column "${lastName}" is still clipped/unreachable at max scroll (land=${JSON.stringify(land)})`;
  } else {
    verdict = 'REACHABLE';
    reason = `last column "${lastName}" reachable (swipe moved the scroller; header lands inside the panner)`;
  }
  return { names: info.names, tableBox: info.tableBox, panner: info.panner, clipper: info.clipper, verdict, reason, swipe, land };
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
    console.log(`        panner : ${JSON.stringify(b.panner)}`);
    console.log(`        reason : ${b.reason}`);
  }
}

// ---------- POSITIVE CONTROLS ----------
console.log('\n=== POSITIVE CONTROLS ===');
let ctrlA = { verdict: 'NOT-RUN' }, ctrlB = { verdict: 'NOT-RUN' };
for (const [label, mode, want] of [['CTRL-A (overflow:hidden, no panner)', 'hidden', 'UNREACHABLE'], ['CTRL-B (overflow-x:auto, scrollable)', 'auto', 'REACHABLE']]) {
  await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  await injectControl(mode);
  const n = await page.evaluate(() => document.querySelectorAll('table').length);
  let found = null;
  for (let i = 0; i < n; i++) {
    const r = await judge(i);
    if (!r) continue;
    // the injected control lives at left=8 inside a 220px host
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

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
console.log('SUMMARY ' + JSON.stringify(findings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
console.log(`CONTROLS ctrlA=${ctrlA.verdict} ctrlB=${ctrlB.verdict}`);
