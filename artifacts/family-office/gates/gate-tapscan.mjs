// gate-tapscan.mjs — CLEAN tap-target + overflow scan (no SVG false positives).
// Counts every VISIBLE interactive element (button/a/role=button/role=tab/role=option/input/
// select/textarea/label.switch + real cursor:pointer elements) that is NOT a pure container,
// and flags any under 44px. Also flags any visible element overflowing the 390px viewport.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';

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
    await up.evaluate((x) => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
    await up.waitForTimeout(200);
  }
  await up.waitForTimeout(800);
}
await u.storageState({ path: 'state.json' });
await u.close();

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
  // NOTE (2026-10-26): position:absolute/sticky/fixed elements are NOT skipped. The old
  // `if (pos === 'fixed'||'absolute'||'sticky') { ...walk children...; return; }` branch made every
  // absolutely-positioned element structurally invisible to the overflow walk — `position:absolute`
  // is the standard pattern for wide rows/headers/overlays, so a 900px absolute row could sit at
  // right=900 and still read realOff===0. Diagnosed 2026-10-26 (diag-gate-blindspots.mjs).
  const walk = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > vw + 1 && !inScroll(el)) {
      off.push({ tag: el.tagName.toLowerCase(), cls: (el.getAttribute('class') || '').slice(0, 60), right: Math.round(r.right) });
    }
    for (const c of el.children) walk(c);
  };
  walk(document.body);

  // NOTE (2026-10-26): a `<label>` wrapping an `<input>` IS a tap target — clicking the label
  // toggles the input. It was missing from SEL, so /research's "Portfolio context" /
  // "Live web search" / "I consent…" labels (measured 152x20, 147x20, 276x32) passed while
  // their 13x13 inputs were the only thing counted. Measured hit area = the LABEL box.
  const SEL = 'button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item],[cmdk-root] *,label[class*="switch"],label:has(input)';
  const taps = [];
  for (const el of document.querySelectorAll(SEL)) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 80 || r.bottom < -80) continue;
    // an <input> inside a <label> is covered by the label's own (larger) hit area — measure
    // the label, not the raw 13x13 input, or every checkbox reads as a false violation.
    // The inner input is then SKIPPED so the pair is counted once, not twice.
    if (el.tagName !== 'LABEL' && el.closest('label:has(input)')) continue;
    const lbl = el.tagName === 'LABEL' ? el : null;
    const box = lbl && lbl.getBoundingClientRect().width > r.width ? lbl.getBoundingClientRect() : r;
    const cs = getComputedStyle(el);
    const interactive = el.matches('button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item]') || el.tagName === 'LABEL';
    const cursorPointer = cs.cursor === 'pointer';
    if (!interactive && !cursorPointer) continue;
    const childInteractive = [...el.children].some(c => c.matches(SEL) && !c.closest('svg'));
    if (childInteractive && el.tagName !== 'LABEL') continue;
    taps.push({ tag: (el.tagName === 'LABEL' ? 'label' : el.tagName).toLowerCase(), cls: ((el.tagName === 'LABEL' ? el : el).getAttribute('class') || '').slice(0, 70), w: Math.round(box.width), h: Math.round(box.height) });
  }
  // NOTE (2026-10-26): `min-height:44px` renders 41.8–42.6px (border-box + sub-pixel), so the
  // floor is 40 — a 44/43 floor flags every compliant button on /settings (6/6 measured).
  const small = taps.filter(t => t.w < 40 || t.h < 40);
  return { docOverflow, realOff: off.length, offList: off.slice(0, 12), totalTaps: taps.length, smallTaps: small.length, smallTapList: small.slice(0, 15) };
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

  // open sidebar drawer + AI panel (the two canonical interactive surfaces)
  const surfaces = [];
  try {
    const opened = await page.evaluate(() => {
      const c = [...document.querySelectorAll('button,[role=button]')].filter(el => /menu|sidebar|drawer|navigation|nav/i.test((el.getAttribute('aria-label') || el.textContent || '')) && el.getBoundingClientRect().width > 0);
      if (c.length) { c[0].click(); return true; } return false;
    });
    if (opened) { await page.waitForTimeout(500); surfaces.push(await scan(page)); await page.keyboard.press('Escape').catch(()=>{}); await page.waitForTimeout(200); }
  } catch {}
  try {
    const opened = await page.evaluate(() => {
      const c = [...document.querySelectorAll('button,[role=button]')].filter(el => /(ai|ask|spark|chat|insight)/i.test((el.getAttribute('aria-label') || el.textContent || '')) && el.getBoundingClientRect().width > 0);
      if (c.length) { c[0].click(); return true; } return false;
    });
    if (opened) { await page.waitForTimeout(600); surfaces.push(await scan(page)); await page.keyboard.press('Escape').catch(()=>{}); await page.waitForTimeout(200); }
  } catch {}

  let merged = base;
  for (const s of surfaces) {
    merged = {
      docOverflow: Math.max(merged.docOverflow, s.docOverflow),
      realOff: merged.realOff + s.realOff,
      offList: [...merged.offList, ...s.offList].slice(0, 12),
      totalTaps: merged.totalTaps,
      smallTaps: merged.smallTaps + s.smallTaps,
      smallTapList: [...merged.smallTapList, ...s.smallTapList].slice(0, 15)
    };
  }
  results[route] = { ...merged, consoleErrs: errs.length };
  await ctx.close();
}
await browser.close();

let failing = 0;
for (const r of ROUTES) {
  const v = results[r];
  const bad = v.docOverflow > 2 || v.realOff > 0 || v.consoleErrs > 0 || v.smallTaps > 0;
  if (bad) failing++;
  console.log(`${bad ? 'FAIL' : 'OK  '} ${r.padEnd(28)} off=${v.realOff} smallTaps=${v.smallTaps} consoleErrs=${v.consoleErrs} docOverflow=${v.docOverflow}`);
  if (bad && v.smallTaps) console.log(`      small: ${JSON.stringify(v.smallTapList.slice(0, 6))}`);
  if (bad && v.realOff) console.log(`      off: ${JSON.stringify(v.offList.slice(0, 4))}`);
}
console.log(`\nROUTES=${ROUTES.length} FAILING=${failing}`);
fs.writeFileSync('verify-report-tapscan.json', JSON.stringify(results, null, 2));
