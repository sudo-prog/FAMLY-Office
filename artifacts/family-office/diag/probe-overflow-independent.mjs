// probe-overflow-independent.mjs — INDEPENDENT overflow probe at 390x844 on LIVE.
// Deliberately does NOT use the gate's exclusion heuristics: it measures the true
// rendered geometry of every table and every interactive element, and reports
// page-level horizontal overflow + table-level overflow (scrollWidth > clientWidth)
// regardless of whether an ancestor is a scroll container.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';

function resolveLaunch() {
  const d = chromium.executablePath();
  if (fs.existsSync(d)) return { executablePath: d };
  const cache = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  let fb = null;
  try {
    for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = path.join(cache, dir, rel);
        if (fs.existsSync(p)) { fb = p; break; }
      }
      if (fb) break;
    }
  } catch {}
  if (fb) return { executablePath: fb };
  return { executablePath: chromium.executablePath() };
}

const ROUTES = [
  '/', '/assets', '/transactions', '/vault', '/entities', '/entities/1',
  '/report', '/projections', '/home-office', '/research', '/tax-report',
  '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications',
  '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks',
  '/research/watchlist', '/assets/prices', '/estate', '/white-label',
  '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'
];

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const consoleErrs = [];
page.on('console', m => { if (m.type() === 'error') consoleErrs.push(m.text()); });
page.on('pageerror', e => consoleErrs.push('pageerror: ' + e.message));

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) {
  for (const d of PIN) {
    await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
    await page.waitForTimeout(180);
  }
  await page.waitForTimeout(700);
}

const out = {};
for (const route of ROUTES) {
  consoleErrs.length = 0;
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1800);
  // open AI panel + sidebar if present
  await page.evaluate(() => {
    const ai = [...document.querySelectorAll('button')].find(b => /AI|Ask|Quick/i.test(b.textContent || '') && b.offsetParent);
    if (ai) ai.click();
    const sb = document.querySelector('[aria-label*="menu" i], [aria-label*="sidebar" i]');
    if (sb) sb.click();
  });
  await page.waitForTimeout(900);

  const res = await page.evaluate((vw) => {
    const doc = document.documentElement;
    const pageOverflow = Math.max(0, doc.scrollWidth - doc.clientWidth);
    // true horizontal overflow of VISIBLE elements (not clipped by an ancestor scroll container)
    const visible = [];
    for (const el of document.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const sc = el.scrollWidth, cc = el.clientWidth;
      if (sc - cc > 1 && (cs.overflowX === 'hidden' || cs.overflowX === 'clip')) {
        // element is being clipped by its own overflow-x:hidden — content is cut, flag it
        let a = el.parentElement, scrollAncestor = false;
        while (a) { const ac = getComputedStyle(a); if (ac.overflowX === 'auto' || ac.overflowX === 'scroll') { scrollAncestor = true; break; } a = a.parentElement; }
        if (!scrollAncestor) visible.push({ kind: 'clipped-self', tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 60), cut: sc - cc });
      }
    }
    const tables = [];
    document.querySelectorAll('table').forEach(t => {
      const r = t.getBoundingClientRect();
      const cs = getComputedStyle(t);
      if (cs.display === 'none' || (r.width === 0 && r.height === 0)) return;
      // nearest scroll ancestor
      let a = t.parentElement, sc = null;
      while (a) { const ac = getComputedStyle(a); if (ac.overflowX === 'auto' || ac.overflowX === 'scroll' || ac.overflowX === 'hidden') { sc = a; break; } a = a.parentElement; }
      const parentBox = sc ? sc.clientWidth : vw;
      tables.push({
        w: Math.round(r.width), scrollW: t.scrollWidth,
        overflowPx: Math.max(0, t.scrollWidth - parentBox),
        parentOverflow: sc ? getComputedStyle(sc).overflowX : 'none',
        inScrollContainer: !!sc,
      });
    });
    // tap targets
    const sel = 'button, a[href], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="combobox"], [role="switch"], input:not([type="hidden"]), select, textarea, summary, [cmdk-item]';
    let taps = 0, small = [];
    document.querySelectorAll(sel).forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      if (cs.pointerEvents === 'none') return;
      taps++;
      if (r.height < 43.5 || r.width < 43.5) {
        small.push({ tag: el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height), cls: (el.className || '').toString().slice(0, 55), txt: (el.textContent || '').trim().slice(0, 22) });
      }
    });
    return { pageOverflow, tables, taps, small, clipped: visible, docH: doc.scrollHeight };
  }, VW);

  out[route] = { ...res, consoleErrs: consoleErrs.length, errs: consoleErrs.slice(0, 5) };
}

fs.writeFileSync('verify-report-independent.json', JSON.stringify(out, null, 1));

let badRoutes = 0;
console.log('route                          pageOv tableOv tables smallTap cons');
for (const [r, v] of Object.entries(out)) {
  const tableOv = v.tables.reduce((s, t) => s + (t.inScrollContainer ? 0 : t.overflowPx), 0);
  const clippedCut = v.clipped.reduce((s, c) => s + c.cut, 0);
  const total = v.pageOverflow + tableOv + clippedCut + v.small.length + v.consoleErrs;
  const flag = total > 0 ? '  <-- FLAG' : '';
  if (total > 0) badRoutes++;
  console.log(`${r.padEnd(30)} ${String(v.pageOverflow).padStart(5)} ${String(tableOv).padStart(7)} ${String(v.tables.length).padStart(6)} ${String(v.small.length).padStart(8)} ${String(v.consoleErrs).padStart(5)}${flag}`);
  if (v.small.length) v.small.slice(0, 6).forEach(s => console.log(`      SMALL ${s.tag} ${s.w}x${s.h} ${s.cls} "${s.txt}"`));
  if (v.clipped.length) v.clipped.slice(0, 4).forEach(c => console.log(`      CLIPPED ${c.tag} cut=${c.cut} ${c.cls}`));
  if (v.consoleErrs) v.errs.forEach(e => console.log(`      ERR ${e.slice(0, 140)}`));
  if (v.tables.some(t => !t.inScrollContainer && t.overflowPx > 0)) v.tables.filter(t => !t.inScrollContainer && t.overflowPx > 0).forEach(t => console.log(`      TABLE w=${t.w} scrollW=${t.scrollW} over=${t.overflowPx}px parent=${t.parentOverflow}`));
}
console.log(`\nROUTES=${ROUTES.length} FLAGGED=${badRoutes}`);
await browser.close();
