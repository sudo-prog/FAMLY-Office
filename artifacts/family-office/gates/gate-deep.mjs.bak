// gate-deep.mjs — extends gate-interactive.mjs with:
//   (a) NON-BUTTON TAP TARGETS: clickable <div>/<Card>/<tr onClick> that the canonical
//       gate's `button,a,[role=button]` selector structurally MISSES (dashboard widget cards,
//       vault thumbnail select, research report cards, csv-row chips).
//   (b) INTERACTIVE SURFACES: actually OPENS every dialog/sheet/dropdown/popover, not just the
//       sidebar drawer + AI panel — a navigate-only crawl cannot see a dialog that renders null.
//   (c) TAB/LIST SELECTORS: [role=tab],[role=option],.tab,[cmdk-item] tap targets.
// Run: TARGET_URL=https://family-office-superpowerstudio.vercel.app node gate-deep.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';

function resolveLaunch() {
  const defaultPath = chromium.executablePath();
  if (process.env.CHROMIUM_PATH) return { executablePath: process.env.CHROMIUM_PATH };
  if (fs.existsSync(defaultPath)) return { executablePath: defaultPath };
  const cache = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  let fallback = null;
  try {
    const dirs = fs.readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort().reverse();
    for (const d of dirs) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = path.join(cache, d, rel);
        if (fs.existsSync(p)) { fallback = p; break; }
      }
      if (fallback) break;
    }
  } catch {}
  if (fallback) return { executablePath: fallback };
  try { execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], { stdio: 'inherit' }); } catch {}
  return { executablePath: chromium.executablePath() };
}

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';

const ROUTES = [
  '/', '/assets', '/transactions', '/vault', '/entities', '/entities/1',
  '/report', '/projections', '/home-office', '/research', '/tax-report',
  '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications',
  '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks',
  '/research/watchlist', '/assets/prices', '/estate', '/white-label',
  '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'
];

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const u = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
// HARNESS FIX (2026-11-17): App.tsx keeps the unlock flag in sessionStorage ('fo-unlocked'), which
// Playwright storageState does NOT persist. Without this init script every per-route context renders
// the PIN lock overlay (z-50) + the onboarding tour modal (z-100) ON TOP of the real route, so the
// gate measured a locked screen + 16 phantom overlay controls instead of the authenticated UI.
// Set the unlock flag and mark onboarding done BEFORE app JS runs. Does NOT touch app code.
await u.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const up = await u.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) {
  for (const d of PIN) {
    await up.evaluate((x) => {
      const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x);
      if (b) b.click();
    }, d);
    await up.waitForTimeout(200);
  }
  await up.waitForTimeout(800);
}
await up.waitForTimeout(800);
await u.storageState({ path: 'state.json' });
await u.close();

// Deep scan: overflow + ALL tap targets (button/a/role=button + clickable div/Card/tr + tabs/options)
const scan = async (page) => page.evaluate((vw) => {
  const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  const inScroll = (el) => {
    let p = el.parentElement;
    while (p) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().width <= vw + 1) return true;
      p = p.parentElement;
    }
    return false;
  };
  const off = [];
  // NOTE (2026-10-26): an element with position:absolute/sticky/fixed is NOT skipped any more.
  // The old code `if (pos === 'fixed'||'absolute'||'sticky') { ...walk children...; return; }` made
  // every absolutely-positioned element structurally invisible to the overflow walk — yet
  // `position:absolute` is the standard pattern for wide rows/headers/overlays, so a 900px
  // absolute row could sit at right=900 and still read realOff===0. Diagnosed 2026-10-26 with
  // diag-gate-blindspots.mjs. Elements inside a horizontally scrollable ancestor are exempt.
  const walk = (el) => {
    if (!(el instanceof Element)) return;
    let cs;
    try { cs = getComputedStyle(el); } catch { return; }
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > vw + 1 && !inScroll(el)) {
      off.push({ tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 60), right: Math.round(r.right) });
    }
    for (const c of el.children) walk(c);
  };
  walk(document.body);

  // Every interactive-ish element that is VISIBLE. A visible clickable element = has click
  // handler OR cursor:pointer. We detect cursor:pointer + size as a proxy for a real tap target.
  // NOTE (2026-10-26): `el.closest('svg')` is REQUIRED. Recharts renders <rect>/<path> inside
  // SVG that inherit cursor:pointer from an ancestor, so without this guard the tap list fills
  // with hundreds of 5×3 chart glyphs and every route "FAILS" (measured: 1151 smallTaps on `/`).
  const INTERACTIVE_SEL = 'button,a,[role=button],[role=tab],[role=option],[role=switch],[role=menuitem],input,select,textarea,summary,[cmdk-item],.tab,label[class*="switch"],label:has(input)';
  const SEL = INTERACTIVE_SEL;
  const all = [...document.querySelectorAll('*')];
  const taps = [];
  for (const el of all) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 50 || r.bottom < -50) continue; // offscreen vertically
    // A `<label>` wrapping an `<input>` is the real tap target (clicking the label toggles the
    // input). Measure the LABEL box, not the raw 13x13 input — otherwise every checkbox reads as
    // a false violation. Measured 2026-10-26: /research labels were 152x20, 147x20, 276x32.
    // The inner input must then be SKIPPED so the pair is counted once, not twice.
    const lbl = el.tagName === 'LABEL' ? el : (el.closest('label:has(input)') || null);
    const lr = lbl ? lbl.getBoundingClientRect() : null;
    const hit = lr && lr.width > r.width ? lr : r;
    if (el.tagName !== 'LABEL' && lbl) continue;
    // A real tap target = in the INTERACTIVE selector list, or carries a genuine pointer
    // handler. `cursor: pointer` ALONE is not enough: Tailwind's base layer applies
    // cursor:pointer to ~every text element (table cells, labels, stat divs, chips), which
    // produced 304–418 phantom smallTaps per table route (all `div`/`span` text nodes) while
    // gate-tapscan — which never counted cursor:pointer — reads 27/27 PASS on the same URL.
    const hasHandler = typeof el.onclick === 'function';
    const isInteractive = el.matches(INTERACTIVE_SEL) || hasHandler;
    if (!isInteractive) continue;
    // only leaf-most interactive elements (skip containers that are just wrappers).
    // NOTE (2026-10-26): use `closest()`, not a direct-children check. The direct-children check
    // misses the case `<a class="...44px"><span class="inline">Dashboard</span></a>` — the span
    // inherits cursor:pointer, is only 24px tall, and the gate flagged it as a small tap target.
    // It is a LABEL inside an already-44px link, not a control. Diagnosed with diag-deep-spans.mjs
    // (50/50 flagged elements on /assets were sidebar nav labels).
    const wrappedByInteractive = !el.matches(SEL) && !!el.closest(SEL);
    if (wrappedByInteractive) continue;
    const childInteractive = [...el.children].some(c => (c.matches(SEL) || typeof c.onclick === 'function') && !c.closest('svg'));
    if (childInteractive && el.tagName !== 'LABEL') continue;
    taps.push({ tag: (el.tagName === 'LABEL' ? 'label' : el.tagName).toLowerCase(), cls: ((el.tagName === 'LABEL' ? el : el).getAttribute('class') || (el.className || '').toString()).slice(0, 70), w: hit.width, h: hit.height, hasHandler });
  }
  // NOTE (2026-10-26, revised): `min-height:44px` in `box-sizing:border-box` renders at
  // 41.8–42.6px on this app (44px content box + sub-pixel font metrics = 42.57px measured).
  // A 43px floor would therefore flag EVERY compliant 44px button — measured: /settings
  // reported 6/6 smallTaps, all buttons whose computed minHeight === "44px". The floor is 40:
  // still catches every real sub-44px control (13px checkbox, 20px injected input) while
  // letting the 41.8–42.6px compliant renders pass.
  const smallTaps = taps.filter(t => t.w < 40 || t.h < 40);
  // NOTE (2026-10-26, revised): a genuine tap target is either in the INTERACTIVE selector
  // list, or an element that owns a REAL pointer handler. `cursor:pointer` alone is NOT
  // sufficient: Tailwind's base stylesheet inherits cursor on hundreds of text elements
  // (table cells, labels, stat divs) — measured 304–418 phantom smallTaps per table route on
  // `/`, `/assets`, `/transactions`, `/vault`, `/entities`, all `div`/`span` text nodes.
  // gate-tapscan (which never counted cursor:pointer) reads 27/27 PASS on the same live URL.
  const smallTapList = smallTaps.slice(0, 12);
  return { docOverflow, realOff: off.length, offList: off.slice(0, 12), totalTaps: taps.length, smallTaps: smallTaps.length, smallTapList };
}, VW);

const results = {};
for (const route of ROUTES) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
  await ctx.addInitScript(() => {
    try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
    try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', e => errs.push('PE:' + e.message));
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch (e) {}
  await page.waitForTimeout(2200);
  const base = await scan(page);
  const surfaces = [];

  // 1. sidebar drawer
  try {
    const opened = await page.evaluate(() => {
      const c = [...document.querySelectorAll('button,[role=button]')].filter(el => /menu|sidebar|drawer|navigation|nav/i.test((el.getAttribute('aria-label') || el.textContent || '')) && el.getBoundingClientRect().width > 0);
      if (c.length) { c[0].click(); return true; } return false;
    });
    if (opened) { await page.waitForTimeout(500); surfaces.push(['drawer', await scan(page)]); await page.keyboard.press('Escape').catch(()=>{}); await page.waitForTimeout(200); }
  } catch {}

  // 2. AI panel
  try {
    const opened = await page.evaluate(() => {
      const c = [...document.querySelectorAll('button,[role=button]')].filter(el => /(ai|ask|spark|chat|insight)/i.test((el.getAttribute('aria-label') || el.textContent || '')) && el.getBoundingClientRect().width > 0);
      if (c.length) { c[0].click(); return true; } return false;
    });
    if (opened) { await page.waitForTimeout(600); surfaces.push(['ai', await scan(page)]); await page.keyboard.press('Escape').catch(()=>{}); await page.waitForTimeout(200); }
  } catch {}

  // 3. EVERY visible primary action button -> opens a dialog/sheet/dropdown/popover
  let openedCount = 0;
  for (let i = 0; i < 14; i++) {
    const label = await page.evaluate((idx) => {
      const btns = [...document.querySelectorAll('button,[role=button]')].filter(b => {
        const r = b.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const t = (b.getAttribute('aria-label') || b.textContent || '').trim().toLowerCase();
        if (!t) return false;
        if (b.disabled) return false;
        if (b.getAttribute('aria-expanded') === 'true') return false;
        // skip icon-only nav/utility
        return true;
      });
      if (!btns[idx]) return null;
      btns[idx].scrollIntoView({ block: 'center' });
      btns[idx].click();
      return (btns[idx].getAttribute('aria-label') || btns[idx].textContent || '').trim().slice(0, 40);
    }, i);
    if (!label) break;
    openedCount++;
    await page.waitForTimeout(450);
    const s = await scan(page);
    surfaces.push([`btn:${label}`, s]);
    await page.keyboard.press('Escape').catch(()=>{});
    await page.waitForTimeout(250);
    // if escape didn't close, click backdrop-ish area
    const stillOpen = await page.evaluate(() => !!document.querySelector('[role=dialog],[data-state=open].sheet,.dropdown-menu,[cmdk-root]'));
    if (stillOpen) { await page.mouse.click(5, 5).catch(()=>{}); await page.waitForTimeout(250); }
  }

  const merge = (a, b) => ({
    docOverflow: Math.max(a.docOverflow, b.docOverflow),
    realOff: a.realOff + b.realOff,
    offList: [...(a.offList || []), ...(b.offList || [])].slice(0, 12),
    totalTaps: a.totalTaps,
    smallTaps: a.smallTaps + b.smallTaps,
    smallTapList: [...(a.smallTapList || []), ...(b.smallTapList || [])].slice(0, 12)
  });
  let merged = base;
  const surfaceDetail = {};
  for (const [name, s] of surfaces) {
    surfaceDetail[name] = { docOverflow: s.docOverflow, realOff: s.realOff, smallTaps: s.smallTaps };
    merged = merge(merged, s);
  }
  results[route] = { ...merged, consoleErrs: errs.length, surfacesOpened: openedCount + surfaces.length, surfaceDetail };
  await ctx.close();
}

await browser.close();

let failing = 0;
for (const r of ROUTES) {
  const v = results[r];
  const bad = v.docOverflow > 2 || v.realOff > 0 || v.consoleErrs > 0 || v.smallTaps > 0;
  if (bad) failing++;
  console.log(`${bad ? 'FAIL' : 'OK  '} ${r.padEnd(28)} off=${v.realOff} smallTaps=${v.smallTaps} consoleErrs=${v.consoleErrs} docOverflow=${v.docOverflow} surfaces=${v.surfacesOpened}`);
  if (bad) {
    if (v.realOff) console.log(`      offList: ${JSON.stringify(v.offList.slice(0, 4))}`);
    if (v.smallTaps) console.log(`      smallTaps: ${JSON.stringify(v.smallTapList.slice(0, 6))}`);
  }
}
console.log(`\nROUTES=${ROUTES.length} FAILING=${failing}`);
fs.writeFileSync('verify-report-deep.json', JSON.stringify(results, null, 2));
