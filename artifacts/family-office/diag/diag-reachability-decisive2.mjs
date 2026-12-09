// diag/diag-reachability-decisive2.mjs — DECISIVE table-reachability probe (replaces the dead
// diag-reachability-touch.mjs, whose own POSITIVE CONTROL FAILED on 2026-12-07).
//
// WHY THE OLD PROBE IS DEAD (measured 2026-12-07):
//   1. It used `page.mouse.down()/move()/up()` to "simulate a finger". In Chromium a MOUSE drag
//      does NOT scroll an overflow container (only a real TOUCH swipe or a scrollbar drag does).
//      So `scrollLeft` never moved on ANY table — including the ones that are obviously
//      scrollable — and the probe printed "a real horizontal drag moved NOTHING" for 14 tables.
//   2. Its verdict text contradicted its own data: it printed
//      `no pannable ancestor: {..."overflowX":"auto","canPan":true...}` — i.e. the panner WAS
//      listed, with canPan:true, while the sentence claimed there was none.
//   3. Its POSITIVE CONTROL ended `POSITIVE_CONTROL_FAIL`: the injected unreachable table was
//      reported `pcVerdict: "ok" / pcReason: "fits"` because the injected table's last header
//      happened to be inside the viewport, and the drag (which cannot scroll) moved nothing.
//      A probe that cannot fail its control has no authority to call anything a defect.
//
// WHAT THIS PROBE DOES DIFFERENTLY:
//   METHOD A — scrollLeft read-back. Set scroll-behavior:auto (html has `scroll-behavior:smooth`,
//     which ANIMATES a programmatic scrollLeft and makes a read straight afterwards observe the
//     PRE-animation position), assign scrollLeft = maxScroll, READ BACK, and require the read-back
//     to equal the target before trusting any geometry.
//   METHOD B — a REAL TOUCH SWIPE via CDP Input.dispatchTouchEvent (touchStart/touchMove/touchEnd).
//     This is what a finger does, and unlike a mouse drag it really scrolls an overflow container.
//   A table is REACHABLE when EITHER method actually moves the scroller AND the last column's
//   right edge then lands inside the viewport (hit-tested with elementFromPoint).
//
// TWO POSITIVE CONTROLS (both must behave, else the whole run is void):
//   CTRL-A  a 900px table inside overflow:hidden with NO pannable ancestor -> MUST be UNREACHABLE.
//   CTRL-B  a 900px table inside overflow-x:auto                            -> MUST be REACHABLE.
//           (A probe that flags both is blind to the difference; a probe that flags neither is dead.)
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-decisive2.mjs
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

// Dismiss overlays (onboarding tour / command palette) that would swallow pointer events.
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

// Analyse every table: find the nearest pannable ancestor and the last column header.
const analyse = () => page.evaluate(() => {
  const V = window.innerWidth;
  const out = [];
  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
    const lastTh = ths[ths.length - 1];
    const tr = table.getBoundingClientRect();
    let panner = null, pannerEl = null, firstClipper = null;
    let p = table.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      const scrollable = (cs.overflowX === 'auto' || cs.overflowX === 'scroll');
      const clipped = (cs.overflowX === 'hidden' || cs.overflowX === 'clip');
      if (scrollable && p.scrollWidth > p.clientWidth + 2 && !panner) {
        panner = { tag: p.tagName.toLowerCase(), cls: String(p.className || '').slice(0, 56), overflowX: cs.overflowX, clientWidth: p.clientWidth, scrollWidth: p.scrollWidth, maxScroll: p.scrollWidth - p.clientWidth, boxL: Math.round(pr.left), boxR: Math.round(pr.right) };
        pannerEl = p;
      }
      if (clipped && p.scrollWidth > p.clientWidth + 2 && !firstClipper) {
        firstClipper = { tag: p.tagName.toLowerCase(), cls: String(p.className || '').slice(0, 56), clientWidth: p.clientWidth, scrollWidth: p.scrollWidth };
      }
      p = p.parentElement;
    }
    const lastR0 = lastTh ? lastTh.getBoundingClientRect().right : tr.right;
    out.push({
      names,
      tableBox: { l: Math.round(tr.left), r: Math.round(tr.right), t: Math.round(tr.top), b: Math.round(tr.bottom) },
      panner, clipper: firstClipper,
      lastRight: Math.round(lastR0),
      lastThIdx: ths.length - 1,
      hasTh: !!lastTh
    });
  }
  return out;
});

// Scroll the table into view so the touch swipe lands on it.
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

// METHOD A: programmatic scrollLeft with smooth-scrolling disabled + READ BACK.
const methodA = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return null;
  const el = (() => { let q = t.parentElement; while (q) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) return q; q = q.parentElement; } return null; })();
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
  let hitOk = null, hitTag = null, lastRight = null, lastLeft = null, inside = null;
  if (last) {
    const r = last.getBoundingClientRect();
    lastRight = Math.round(r.right); lastLeft = Math.round(r.left);
    inside = r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth + 1;
    if (inside) {
      const px = Math.min(window.innerWidth - 1, Math.max(0, r.right - 3));
      const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(px, py);
      hitOk = !!(hit && (hit === last || last.contains(hit)));
      hitTag = hit ? hit.tagName.toLowerCase() : null;
    }
  }
  const applied = readBack >= maxScroll - 2;
  // restore
  el.scrollLeft = 0; el.style.scrollBehavior = prevB; document.documentElement.style.scrollBehavior = htmlPrev;
  return { panner: true, maxScroll, readBack, applied, moved: readBack > 2, lastRight, lastLeft, inside, hitOk, hitTag };
}, idx);

// METHOD B: a REAL TOUCH SWIPE via CDP (touchStart -> touchMove* -> touchEnd).
async function methodB(idx) {
  const geo = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    if (!t) return null;
    const el = (() => { let q = t.parentElement; while (q) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) return q; q = q.parentElement; } return null; })();
    if (!el) return { panner: false };
    const r = t.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const y = Math.min(window.innerHeight - 4, Math.max(4, Math.min(r.top + Math.min(r.height, 40) / 2, er.bottom - 4)));
    const x1 = Math.min(window.innerWidth - 6, er.left + er.width - 12);
    const x2 = Math.max(2, er.left + 12);
    return { panner: true, y, x1, x2, sl0: el.scrollLeft, sw: el.scrollWidth, cw: el.clientWidth };
  }, idx);
  if (!geo || !geo.panner) return geo ? { panner: false } : null;
  const cdp = await ctx.newCDPSession(page);
  const pt = (x) => [{ x, y: geo.y, radiusX: 6, radiusY: 6, force: 1, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(geo.x1) });
  const steps = 10;
  for (let s = 1; s <= steps; s++) {
    const x = geo.x1 + (geo.x2 - geo.x1) * (s / steps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  const after = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    const el = (() => { let q = t.parentElement; while (q) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) return q; q = q.parentElement; } return null; })();
    if (!el) return null;
    const ths = [...t.querySelectorAll('thead th')];
    const last = ths[ths.length - 1];
    const r = last ? last.getBoundingClientRect() : null;
    let hitOk = null, hitTag = null, inside = null;
    if (r) {
      inside = r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth + 1;
      if (inside) {
        const px = Math.min(window.innerWidth - 1, Math.max(0, r.right - 3));
        const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
        const hit = document.elementFromPoint(px, py);
        hitOk = !!(hit && (hit === last || last.contains(hit)));
        hitTag = hit ? hit.tagName.toLowerCase() : null;
      }
    }
    return { sl: el.scrollLeft, lastRight: r ? Math.round(r.right) : null, lastLeft: r ? Math.round(r.left) : null, inside, hitOk, hitTag };
  }, idx);
  await cdp.detach().catch(() => {});
  return { panner: true, before: geo.sl0, after, moved: !!after && after.sl > geo.sl0 + 2 };
}

// Inject a control table with a chosen ancestor overflow mode.
async function injectControl(mode) {
  await page.evaluate((m) => {
    document.getElementById('pc-host')?.remove();
    const src = document.querySelector('table');
    if (!src) return;
    const host = document.createElement('div');
    host.id = 'pc-host';
    const ox = m === 'auto' ? 'overflow-x:auto' : 'overflow:hidden';
    host.setAttribute('style', `width:220px;height:140px;${ox};position:absolute;top:10px;left:8px;z-index:99999;background:#fee`);
    const inner = document.createElement('div');
    inner.setAttribute('style', 'width:900px;height:140px');
    const clone = src.cloneNode(true);
    clone.setAttribute('style', 'width:900px;display:block');
    inner.appendChild(clone);
    host.appendChild(inner);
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
  const a = await methodA(idx);
  const b = await methodB(idx);
  const lastName = info.names[info.names.length - 1] || '(last)';
  let verdict, reason;

  const aWorked = !!(a && a.panner && a.applied && a.moved);
  const bWorked = !!(b && b.panner && b.moved);
  const landedOk = (a && a.inside && a.hitOk === true) || (b && b.after && b.after.inside && b.after.hitOk === true);

  if (info.panner && (aWorked || bWorked) && landedOk) {
    verdict = 'REACHABLE';
    reason = `last column "${lastName}" is reachable (${aWorked ? 'scrollLeft read-back' : 'real touch swipe'} moved the scroller, header hit-testable inside the viewport)`;
  } else if (info.panner && (aWorked || bWorked) && !landedOk) {
    verdict = 'UNREACHABLE';
    reason = `the scroller MOVED but the last column "${lastName}" is still clipped/unreachable (A:${JSON.stringify(a && { applied: a.applied, moved: a.moved, inside: a.inside, hitOk: a.hitOk, lastRight: a.lastRight })} B:${JSON.stringify(b && b.after)})`;
  } else if (info.panner) {
    verdict = 'UNREACHABLE';
    reason = `a pannable ancestor exists ("${info.panner.cls}" cw=${info.panner.clientWidth} sw=${info.panner.scrollWidth}) but NEITHER scrollLeft assignment NOR a real touch swipe moved it (A:${JSON.stringify(a && { applied: a.applied, readBack: a.readBack, maxScroll: a.maxScroll })} B:${JSON.stringify(b && { before: b.before, after: b.after && b.after.sl })})`;
  } else if (info.lastRight > vw + 1) {
    verdict = 'UNREACHABLE';
    reason = `no pannable ancestor and the last column "${lastName}" right edge ${info.lastRight} > viewport ${vw}${info.clipper ? `; clipped by "${info.clipper.cls}" (cw=${info.clipper.clientWidth} sw=${info.clipper.scrollWidth})` : ''}`;
  } else {
    verdict = 'REACHABLE';
    reason = `fits without scrolling (last right ${info.lastRight} <= viewport ${vw})`;
  }
  return { names: info.names, tableBox: info.tableBox, panner: info.panner, clipper: info.clipper, verdict, reason, a, b };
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
