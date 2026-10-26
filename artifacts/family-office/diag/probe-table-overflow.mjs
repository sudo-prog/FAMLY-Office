// probe-table-overflow.mjs — measure each table's scrollWidth vs its parent at 390px.
// A table that is UNWRAPPED and has scrollWidth > parent width WILL overflow on mobile
// once text stops wrapping (long description / long document title).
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
const PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const u = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const up = await u.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await up.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await up.waitForTimeout(200); await up.waitForTimeout(400); }
await u.storageState({ path: 'state.json' });
await u.close();

for (const route of ['/report', '/report/export-pdf']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
  const page = await ctx.newPage();
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const out = await page.evaluate(() => {
    const rows = [];
    document.querySelectorAll('table').forEach((t, i) => {
      const parent = t.parentElement;
      const pr = parent.getBoundingClientRect();
      const tr = t.getBoundingClientRect();
      // is there an overflow-x-auto/scroll/hidden ancestor within 400px?
      let p = parent, guarded = false;
      while (p) { const cs = getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().width <= 392) { guarded = true; break; } p = p.parentElement; }
      rows.push({ i, cls: (t.getAttribute('class') || ''), parentCls: (parent.getAttribute('class') || '').slice(0, 60), tableW: Math.round(tr.width), parentW: Math.round(pr.width), scrollW: t.scrollWidth, guarded });
    });
    return { docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, rows };
  });
  console.log(`\n### ${route}  docOverflow=${out.docOverflow}`);
  for (const r of out.rows) console.log(`  table#${r.i} guarded=${r.guarded} tableW=${r.tableW} scrollW=${r.scrollW} parentW=${r.parentW}  parent="${r.parentCls}"`);
  await ctx.close();
}
await browser.close();
