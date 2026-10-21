// gate-interactive.mjs — opens the AI panel + sidebar drawer per route and re-scans for overflow
// MOBILE-UI-STANDARD at 390x844 on the LIVE prod URL.
//
// GATE INTEGRITY (2026-10-22): this harness went DEAD on 2026-10-22 — playwright@1.61.1
// pins chromium build 1228, which was not in ~/.cache/ms-playwright (only 1234/1243 were),
// so chromium.launch() threw "Executable doesn't exist" and the run produced NO output at all
// (easy to mistake for a hung or silent PASS). Fix: if the pinned build is missing, fall back to
// the newest cached build; if none is cached, auto-download the pinned one. Never silently pass.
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
  if (fallback) {
    console.log(`[gate] pinned chromium missing; falling back to cached ${fallback}`);
    return { executablePath: fallback };
  }
  console.log('[gate] no cached chromium; downloading pinned build ...');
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
  const walk = (el) => {
    const cs = getComputedStyle(el);
    const pos = cs.position;
    if (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') { for (const c of el.children) walk(c); return; }
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > vw + 1 && !inScroll(el)) {
      off.push({ tag: el.tagName.toLowerCase(), right: Math.round(r.right) });
    }
    for (const c of el.children) walk(c);
  };
  walk(document.body);
  const taps = [...document.querySelectorAll('button,a,[role=button]')]
    .map(e => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })
    .filter(t => t.h > 0);
  const smallTaps = taps.filter(t => t.w < 44 || t.h < 44).length;
  return { docOverflow, realOff: off.length, offList: off.slice(0, 10), totalTaps: taps.length, smallTaps };
}, VW);

const results = {};
for (const route of ROUTES) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', e => errs.push('PE:' + e.message));
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch (e) {}
  await page.waitForTimeout(2200);
  const base = await scan(page);

  // Open sidebar drawer (hamburger)
  let drawer = null;
  try {
    const opened = await page.evaluate(() => {
      const candidates = [...document.querySelectorAll('button, [role=button]')].filter(el => {
        const t = (el.getAttribute('aria-label') || el.textContent || '').toLowerCase();
        return /menu|sidebar|drawer|navigation|nav/.test(t) && el.getBoundingClientRect().width > 0;
      });
      if (candidates.length) { candidates[0].click(); return true; }
      return false;
    });
    if (opened) { await page.waitForTimeout(500); drawer = await scan(page); await page.keyboard.press('Escape').catch(()=>{}); await page.waitForTimeout(200); }
  } catch {}

  // Open AI panel (try Sparkles / "AI" / FAB-like button)
  let ai = null;
  try {
    const opened = await page.evaluate(() => {
      const cands = [...document.querySelectorAll('button, [role=button]')].filter(el => {
        const t = (el.getAttribute('aria-label') || el.textContent || '').toLowerCase();
        return /(ai|ask|spark|chat|insight)/.test(t) && el.getBoundingClientRect().width > 0;
      });
      if (cands.length) { cands[0].click(); return true; }
      return false;
    });
    if (opened) { await page.waitForTimeout(600); ai = await scan(page); }
  } catch {}

  const merged = {
    docOverflow: Math.max(base.docOverflow, drawer?.docOverflow || 0, ai?.docOverflow || 0),
    realOff: base.realOff + (drawer?.realOff || 0) + (ai?.realOff || 0),
    offList: [...(base.offList||[]), ...((drawer?.offList)||[]), ...((ai?.offList)||[])].slice(0, 10),
    totalTaps: base.totalTaps,
    smallTaps: base.smallTaps,
    consoleErrs: errs.length
  };
  results[route] = merged;
  await ctx.close();
}

await browser.close();

let failing = 0;
for (const r of ROUTES) {
  const v = results[r];
  const bad = v.docOverflow > 2 || v.realOff > 0 || v.consoleErrs > 0 || v.smallTaps > 0;
  if (bad) failing++;
  console.log(`${bad?'FAIL':'OK  '} ${r.padEnd(28)} off=${v.realOff} smallTaps=${v.smallTaps} consoleErrs=${v.consoleErrs} docOverflow=${v.docOverflow}`);
}
console.log(`\nROUTES=${ROUTES.length} FAILING=${failing}`);
fs.writeFileSync && (await import('fs')).writeFileSync('verify-report-interactive.json', JSON.stringify(results, null, 2));
