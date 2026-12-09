// diag/diag-auditlog-pan.mjs — decisive probe for the /admin/audit-log clipped "Timestamp" column.
// Question: with the table inside a Radix <ScrollArea> whose Viewport is overflow-x:hidden,
// is the right-hand "Timestamp" column reachable by ANY user gesture?
// Checks: (1) Radix horizontal scrollbar presence + its enabled state, (2) Viewport scrollWidth vs
// clientWidth, (3) whether a REAL touch drag on the table moves the viewport's scrollLeft,
// (4) before/after screenshots so the verdict can be eyeballed.
import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, VH = 844, PIN = process.env.PIN || '123456';
const ROUTE = '/admin/audit-log';
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.env.HOME || '/tmp', '.hermes/profiles/chief-of-staff/cache/scratch', 'fo-auditlog-' + Date.now());
fs.mkdirSync(SHOT_DIR, { recursive: true });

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
await page.goto(BASE + ROUTE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const state = await page.evaluate(() => {
  const t = document.querySelector('table');
  if (!t) return { err: 'no table' };
  t.scrollIntoView({ block: 'center' });
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const viewport = t.closest('[data-radix-scroll-area-viewport]');
  const bars = [...document.querySelectorAll('[data-radix-scroll-area-scrollbar]')].map(b => ({
    orientation: b.getAttribute('data-orientation'), state: b.getAttribute('data-state'), visible: b.offsetParent !== null || getComputedStyle(b).display !== 'none'
  }));
  const vr = viewport ? viewport.getBoundingClientRect() : null;
  const lr = last.getBoundingClientRect();
  return {
    lastHeader: (last.textContent || '').trim(),
    lastRect: { l: Math.round(lr.left), r: Math.round(lr.right) },
    viewportFound: !!viewport,
    viewportOverflowX: viewport ? getComputedStyle(viewport).overflowX : null,
    viewportScrollLeft: viewport ? viewport.scrollLeft : null,
    viewportScrollWidth: viewport ? viewport.scrollWidth : null,
    viewportClientWidth: viewport ? viewport.clientWidth : null,
    viewportRect: vr ? { l: Math.round(vr.left), r: Math.round(vr.right) } : null,
    radixBars: bars,
    tableRight: Math.round(t.getBoundingClientRect().right),
    bodyScrollWidth: document.documentElement.scrollWidth
  };
});
console.log('STATE ' + JSON.stringify(state, null, 2));

await page.screenshot({ path: path.join(SHOT_DIR, 'before.png') }).catch(() => {});

// REAL touch drag across the table (finger swipe left -> content should move right)
const box = await page.evaluate(() => {
  const t = document.querySelector('table');
  const r = t.getBoundingClientRect();
  return { x: Math.round(r.left + 60), y: Math.round(r.top + 30), right: Math.round(r.right) };
});
console.log('DRAG_START ' + JSON.stringify(box));
try {
  await page.touchscreen.tap(box.x, box.y);
} catch {}
// use CDP-free mouse drag with touch enabled (Playwright maps mouse to pointer events; hasTouch context)
try {
  await page.mouse.move(box.x + 150, box.y);
  await page.mouse.down();
  for (let i = 0; i < 12; i++) await page.mouse.move(box.x + 150 - i * 12, box.y);
  await page.mouse.up();
} catch (e) { console.log('drag err ' + e.message); }
await page.waitForTimeout(600);

const after = await page.evaluate(() => {
  const t = document.querySelector('table');
  const viewport = t.closest('[data-radix-scroll-area-viewport]');
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const lr = last.getBoundingClientRect();
  const wrap = t.parentElement;
  return {
    lastRect: { l: Math.round(lr.left), r: Math.round(lr.right) },
    viewportScrollLeft: viewport ? viewport.scrollLeft : null,
    wrapperScrollLeft: wrap ? wrap.scrollLeft : null,
    tableRight: Math.round(t.getBoundingClientRect().right),
    docScrollWidth: document.documentElement.scrollWidth
  };
});
console.log('AFTER_DRAG ' + JSON.stringify(after));
await page.screenshot({ path: path.join(SHOT_DIR, 'after.png') }).catch(() => {});

const moved = after.viewportScrollLeft !== state.viewportScrollLeft || after.wrapperScrollLeft !== 0 || after.lastRect.l !== state.lastRect.l;
console.log('MOVED_AFTER_DRAG ' + moved);
console.log('SHOTS ' + SHOT_DIR);
await browser.close();
