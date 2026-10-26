// probe-tabs.mjs — switch to EVERY report tab and export-pdf report option, then measure each
// table's scrollWidth vs its guard. An unwrapped wide table only shows up when the right tab is open.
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
    rows.push({ i, tableW: Math.round(t.getBoundingClientRect().width), scrollW: t.scrollWidth, parentW: Math.round(parent.getBoundingClientRect().width), guarded });
  });
  return { docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, rows };
};

async function clickNthButtonMatching(page, re, n) {
  return page.evaluate(([src, idx]) => {
    const r = new RegExp(src, 'i');
    const btns = [...document.querySelectorAll('button')].filter(b => r.test((b.textContent || '').trim()) && b.getBoundingClientRect().width > 0);
    if (!btns[idx]) return false;
    btns[idx].scrollIntoView({ block: 'center' }); btns[idx].click(); return true;
  }, [re.source, n]);
}

for (const route of ['/report', '/report/export-pdf']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
  const page = await ctx.newPage();
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(2500);
  console.log(`\n### ${route}`);
  // click every button whose text looks like a tab/option, up to 12
  for (let i = 0; i < 12; i++) {
    const ok = await clickNthButtonMatching(page, /(general|lawyer|tax|advisor|wealth|portfolio|estate|accountant|cgt|balance|income|document|net worth|export)/, i);
    if (!ok) break;
    await page.waitForTimeout(700);
    const m = await page.evaluate(measure);
    const unguardedWide = m.rows.filter(r => !r.guarded && r.scrollW > r.parentW + 2);
    console.log(`  tab#${i} docOverflow=${m.docOverflow} tables=${m.rows.length} unguardedWide=${unguardedWide.length}`);
    if (unguardedWide.length) console.log(`     ${JSON.stringify(unguardedWide)}`);
  }
  await ctx.close();
}
await browser.close();
