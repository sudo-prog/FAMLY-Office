// probe-labels.mjs — measure <label> tap targets (checkbox/radio rows) at 390x844 LIVE.
// The global CSS floor covers `button, a, [role="button"]` but NOT `label`, so a
// consent/checkbox row can render ~20px tall while remaining the actual tap target.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const PIN = process.env.PIN || '123456';
function resolveLaunch() {
  const d = chromium.executablePath();
  if (fs.existsSync(d)) return { executablePath: d };
  const cache = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  let fb = null;
  try { for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) { for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) { const p = path.join(cache, dir, rel); if (fs.existsSync(p)) { fb = p; break; } } if (fb) break; } } catch {}
  return { executablePath: fb || chromium.executablePath() };
}
const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/report', '/projections', '/home-office', '/research', '/tax-report', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];
const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(700);
const findings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1600);
  // open any AI panel + any dialog trigger to surface hidden labels
  await page.evaluate(() => {
    const ai = [...document.querySelectorAll('button')].find(b => /^(ai|ai chat|quick ask)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
    if (ai) ai.click();
    const dlg = [...document.querySelectorAll('button')].find(b => /^(add|new|create|edit|upload|import|settings|export csv)$/i.test((b.textContent || '').trim()));
    if (dlg) dlg.click();
  });
  await page.waitForTimeout(1000);
  const m = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('label')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
      let a = el.parentElement, hd = false;
      while (a) { if (a.classList && a.classList.contains('fo-sidebar')) { if (a.getBoundingClientRect().width < 5) hd = true; break; } a = a.parentElement; }
      if (hd) continue;
      // only labels that are interactive (contain an input, or have cursor:pointer)
      const interactive = el.querySelector('input,select,textarea,button') || cs.cursor === 'pointer';
      if (!interactive) continue;
      out.push({ h: Math.round(r.height), w: Math.round(r.width), cls: (el.className || '').toString().slice(0, 45), txt: (el.textContent || '').trim().slice(0, 25) });
    }
    return out;
  });
  const small = m.filter(x => x.h < 43.5);
  if (small.length) findings.push({ route, small, total: m.length });
}
fs.writeFileSync('verify-report-labels.json', JSON.stringify(findings, null, 1));
console.log(`routes with sub-44px interactive labels: ${findings.length}`);
findings.forEach(f => { console.log(`\n${f.route}  labels=${f.total}`); f.small.slice(0, 8).forEach(s => console.log(`   h=${s.h} w=${s.w} "${s.txt}" ${s.cls}`)); });
await browser.close();
