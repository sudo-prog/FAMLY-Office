// probe-tables-all.mjs — measure EVERY unwrapped table across all routes: is it visible at 390px,
// and does it overflow (scrollWidth > parent width) now or once text stops wrapping?
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';
function resolveLaunch() {
  const d = chromium.executablePath();
  if (fs.existsSync(d)) return { executablePath: d };
  const cache = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  let fb = null;
  try { for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) { for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) { const p = path.join(cache, dir, rel); if (fs.existsSync(p)) { fb = p; break; } } if (fb) break; } } catch {}
  if (fb) return { executablePath: fb };
  try { execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], { stdio: 'inherit' }); } catch {}
  return { executablePath: chromium.executablePath() };
}
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const PIN = process.env.PIN || '123456';
const ROUTES = ['/', '/home-office', '/tax-report', '/report', '/report/export-pdf', '/estate', '/assets/prices', '/admin/users', '/property'];
const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const u = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const up = await u.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await up.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await up.waitForTimeout(200); await up.waitForTimeout(400); }
await u.storageState({ path: 'state.json' });
await u.close();

const measure = () => {
  const rows = [];
  document.querySelectorAll('table').forEach((t, i) => {
    const parent = t.parentElement;
    let p = parent, guarded = false;
    while (p) { const cs = getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().width <= 392) { guarded = true; break; } p = p.parentElement; }
    const r = t.getBoundingClientRect();
    const vis = r.width > 0 && r.height > 0 && getComputedStyle(t).display !== 'none' && getComputedStyle(parent).display !== 'none';
    rows.push({ i, visible: vis, guarded, tableW: Math.round(r.width), scrollW: t.scrollWidth, parentW: Math.round(parent.getBoundingClientRect().width) });
  });
  return { docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, rows };
};

for (const route of ROUTES) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
  const page = await ctx.newPage();
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(2200);
  const m = await page.evaluate(measure);
  const bad = m.rows.filter(r => r.visible && !r.guarded && r.scrollW > r.parentW + 2);
  console.log(`${route.padEnd(24)} docOverflow=${m.docOverflow} visibleTables=${m.rows.filter(r=>r.visible).length} unwrappedOverflowing=${bad.length}`);
  for (const r of m.rows.filter(r => r.visible && !r.guarded)) console.log(`    table#${r.i} tableW=${r.tableW} scrollW=${r.scrollW} parentW=${r.parentW} ${r.scrollW > r.parentW + 2 ? '<< OVERFLOW' : ''}`);
  await ctx.close();
}
await browser.close();
