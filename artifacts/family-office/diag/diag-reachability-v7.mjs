// diag/diag-reachability-v7.mjs — v6 with the remaining instrument bugs fixed.
//
// FIXES OVER v6 (each was an INSTRUMENT bug that produced false verdicts):
//   1. SMOOTH-SCROLL on the WINDOW. `html { scroll-behavior: smooth }` (src/index.css:279) makes
//      `window.scrollBy(...)` ANIMATE, so a rect read straight afterwards observes the
//      PRE-animation position. v6's prepare() scrolled the table into view this way and then
//      measured the OLD position — which is why v6 reported `gesture: table not vertically on
//      screen` for tables at y=845 and y=1549. prepare() now forces scroll-behavior:auto on
//      documentElement before scrolling and waits for the scroll to settle.
//   2. HIDDEN TABLES. A table whose rect is 0x0 does not exist at this viewport (e.g.
//      `/entities` renders a `hidden sm:block` desktop table plus a separate mobile layout).
//      v6 measured it as an unreachable column with lastRight=0. Such tables are now SKIPPED.
//   3. HIT-TEST positioning. The last header is hit-tested at its own rect (never clamped into
//      the viewport) and only when it is fully on screen in BOTH axes; otherwise the hit lands
//      on an unrelated element at that Y (v6's hitTag "div" artefact).
//   4. VISUAL PROOF: a PNG is written for every table route after the container chain has been
//      scrolled to its end, so a human can see the last column on screen.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-v7.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = Number(process.env.VW || 390);
const VH = Number(process.env.VH || (VW === 320 ? 568 : 844));
const PIN = process.env.PIN || '123456';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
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

// Collect the table + its scroll-container chain, with full ancestor diagnostics.
const collect = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return null;
  const ths = [...t.querySelectorAll('thead th')];
  const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
  const lastTh = ths[ths.length - 1];
  const scrollers = [];
  const anc = [];
  const chain = [t];
  let p = t.parentElement;
  while (p && p !== document.body && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
  for (const el of chain) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    anc.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 48), ox: cs.overflowX, oy: cs.overflowY, disp: cs.display, cw: el.clientWidth, sw: el.scrollWidth, w: Math.round(r.width), h: Math.round(r.height) });
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') {
      scrollers.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 56), isSelf: el === t, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, sl: el.scrollLeft, maxScroll: el.scrollWidth - el.clientWidth });
    }
  }
  const tr = t.getBoundingClientRect();
  const cs = getComputedStyle(t);
  return {
    names,
    tableBox: { l: Math.round(tr.left), r: Math.round(tr.right), t: Math.round(tr.top), b: Math.round(tr.bottom), w: Math.round(tr.width), h: Math.round(tr.height) },
    tableDisplay: cs.display,
    hidden: tr.width < 1 || tr.height < 1,
    scrollers, anc,
    lastRight: lastTh ? Math.round(lastTh.getBoundingClientRect().right) : Math.round(tr.right),
    lastName: names[names.length - 1] || '(last)'
  };
}, idx);

// Scroll the table vertically into view with smooth scrolling DISABLED, then wait for it to settle.
const prepare = (idx) => page.evaluate(async (i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return { ok: false };
  const html = document.documentElement;
  const prev = html.style.scrollBehavior;
  html.style.scrollBehavior = 'auto';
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
      window.scrollTo({ top: window.scrollY + (r.top - window.innerHeight / 3), behavior: 'instant' });
    }
  }
  await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
  html.style.scrollBehavior = prev;
  const r2 = t.getBoundingClientRect();
  return { ok: true, top: Math.round(r2.top), bottom: Math.round(r2.bottom) };
}, idx);

// Scroll EVERY container in the chain to its end and measure where the last column lands.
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
  let lastRight = null, lastLeft = null, horizInViewport = null, fullyVisible = null, hitOk = null, hitTag = null, hitCls = null;
  if (last) {
    const r = last.getBoundingClientRect();
    lastRight = Math.round(r.right); lastLeft = Math.round(r.left);
    horizInViewport = r.left < vw - 1 && r.right > 1;
    fullyVisible = r.top >= 0 && r.bottom <= vh && r.left >= 0 && r.right <= vw;
    // hit-test ONLY when the header is fully on screen in BOTH axes
    if (fullyVisible) {
      const px = Math.min(vw - 1, Math.max(0, r.right - 3));
      const py = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(px, py);
      hitOk = !!(hit && (hit === last || last.contains(hit)));
      hitTag = hit ? hit.tagName.toLowerCase() : null;
      hitCls = hit ? String(hit.className || '').slice(0, 44) : null;
    }
  }
  return { readBacks, lastRight, lastLeft, horizInViewport, fullyVisible, hitOk, hitTag, hitCls, anyScrolled: readBacks.some(r => r.max > 0 && r.sl >= r.max - 2) };
}, idx);

async function judge(idx) {
  const info0 = await collect(idx);
  if (!info0) return null;
  if (info0.hidden) return { names: info0.names, tableBox: info0.tableBox, verdict: 'SKIPPED', reason: `table is not rendered at ${VW}px (display=${info0.tableDisplay}, box=${JSON.stringify(info0.tableBox)}) — a separate mobile layout is used`, hidden: true };
  const prep = await prepare(idx);
  if (!prep.ok) return null;
  await page.waitForTimeout(100);
  const info = await collect(idx);
  if (!info) return null;
  const vw = await page.evaluate(() => window.innerWidth);
  const land = await scrollAllToEnd(idx);
  const lastName = info.lastName;
  const scrollable = info.scrollers.some(s => s.maxScroll > 0);

  let verdict, reason;
  if (!scrollable) {
    if (info.lastRight > vw + 1) {
      verdict = 'UNREACHABLE';
      reason = `NO scrollable ancestor (overflow-x:auto|scroll) and the last column "${lastName}" right edge ${info.lastRight} > viewport ${vw} — the column cannot be reached by any gesture. ANCESTORS=${JSON.stringify(info.anc)}`;
    } else {
      verdict = 'REACHABLE';
      reason = `fits without scrolling (last right ${info.lastRight} <= viewport ${vw})`;
    }
  } else if (land && land.anyScrolled && land.horizInViewport && (land.hitOk === true || land.fullyVisible === false)) {
    verdict = 'REACHABLE';
    reason = `last column "${lastName}" reachable — the container chain scrolls to its end (${JSON.stringify(land.readBacks)}) and the header lands at x=${land.lastLeft}..${land.lastRight} (viewport ${vw}); ${land.fullyVisible ? 'hit-tests to itself' : 'vertically below the fold (the user scrolls down to it)'}`;
  } else {
    verdict = 'UNREACHABLE';
    reason = `the last column "${lastName}" cannot be brought into the viewport: chain=${JSON.stringify(info.scrollers.map(s => s.cls + ' cw=' + s.clientWidth + ' sw=' + s.scrollWidth + ' max=' + s.maxScroll))}, land=${JSON.stringify(land)}`;
  }
  return { names: info.names, tableBox: info.tableBox, verdict, reason, land };
}

// ---------- MAIN SWEEP ----------
let defectRoutes = 0;
const findings = [];
for (const route of ROUTES) {
  if (ONLY && !ONLY.includes(route)) continue;
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const n = await page.evaluate(() => document.querySelectorAll('table').length);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const r = await judge(i);
    if (r) rows.push(r);
  }
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  const skipped = rows.filter(r => r.verdict === 'SKIPPED');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} defect=${bad.length}${skipped.length ? ' skipped=' + skipped.length : ''}`);
  for (const b of bad) {
    findings.push({ route, headers: b.names, reason: b.reason });
    console.log(`     UNREACHABLE: headers=${JSON.stringify(b.names)} box=${JSON.stringify(b.tableBox)}`);
    console.log(`        reason : ${b.reason}`);
  }
  for (const s of skipped) console.log(`     SKIPPED: ${s.reason}`);
  // visual proof: scroll the first table's chain to its end and screenshot
  if (rows.length) {
    await page.evaluate(() => {
      const t = document.querySelector('table');
      if (!t) return;
      const chain = [t];
      let p = t.parentElement;
      while (p && p !== document.body && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
      const htmlPrev = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = 'auto';
      for (const el of chain) { const cs = getComputedStyle(el); if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') { el.style.scrollBehavior = 'auto'; el.scrollLeft = el.scrollWidth - el.clientWidth; } }
      document.documentElement.style.scrollBehavior = htmlPrev;
      t.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await page.waitForTimeout(500);
    const shot = path.join(SHOT_DIR, 'v7-' + route.replace(/\//g, '_') + '-' + VW + '.png');
    await page.screenshot({ path: shot, fullPage: false });
    console.log('     SCREENSHOT ' + shot);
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
    if (m === 'auto') t.setAttribute('style', 'display:block;width:100%;overflow-x:auto;min-width:640px;table-layout:fixed;border-collapse:collapse');
    else t.setAttribute('style', 'width:900px;table-layout:fixed;border-collapse:collapse');
    const thead = document.createElement('thead');
    const tr = document.createElement('tr');
    for (let i = 0; i < 6; i++) { const th = document.createElement('th'); th.setAttribute('style', 'width:150px;height:28px;text-align:left'); th.textContent = 'COL' + i; tr.appendChild(th); }
    thead.appendChild(tr);
    const tbody = document.createElement('tbody');
    for (let r = 0; r < 3; r++) { const row = document.createElement('tr'); for (let i = 0; i < 6; i++) { const td = document.createElement('td'); td.setAttribute('style', 'width:150px;height:28px'); td.textContent = 'c' + r + '-' + i; row.appendChild(td); } tbody.appendChild(row); }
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

await browser.close();
console.log(`\nW=${VW} ROUTES=${ONLY ? ONLY.length : ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
console.log('SUMMARY ' + JSON.stringify(findings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
console.log(`CONTROLS ctrlA=${ctrlA.verdict} ctrlB=${ctrlB.verdict}`);
