// probe-dialog-controls.mjs — opens every dialog/sheet/popover trigger at 390x844 on LIVE
// and measures the TRUE rendered height of every native <select>, <input>, <textarea>,
// <button> and ARIA-role control inside the opened surface. The global CSS tap floor
// (`button, a, [role="button"] { min-height:44px }`) does NOT cover `select`, so native
// selects can silently fall through to 36px (h-9) with no min-height companion.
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
const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/report', '/projections', '/home-office', '/research', '/tax-report', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(700);

const triggers = ['add', 'new', 'create', 'edit', 'upload', 'import', 'invite', 'assign', 'manage', 'send', 'generate', 'export csv', 'add document', 'new entity', 'new asset', 'new transaction', 'log time', 'add client', 'add expense'];
const findings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1600);
  const cands = await page.evaluate((trigs) => {
    const out = [];
    [...document.querySelectorAll('button')].forEach((b, i) => {
      const t = (b.textContent || '').trim().toLowerCase();
      const r = b.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (trigs.some(k => t === k)) out.push({ i, t: (b.textContent || '').trim().slice(0, 30) });
    });
    return out.slice(0, 6);
  }, triggers);

  for (const c of cands) {
    const opened = await page.evaluate(({ i }) => {
      const all = [...document.querySelectorAll('button')];
      const b = all[i];
      if (!b) return false;
      b.click();
      return true;
    }, c);
    if (!opened) continue;
    await page.waitForTimeout(1000);
    const meas = await page.evaluate(() => {
      // only measure controls that are actually visible right now (a dialog/sheet is open)
      const res = [];
      const sel = 'select, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, button, [role="combobox"], [role="listbox"]';
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
        // skip controls inside a collapsed/hidden drawer
        let a = el.parentElement, hiddenDrawer = false;
        while (a) { if (a.classList && a.classList.contains('fo-sidebar')) { if (a.getBoundingClientRect().width < 5) hiddenDrawer = true; break; } a = a.parentElement; }
        if (hiddenDrawer) continue;
        res.push({ tag: el.tagName.toLowerCase(), h: Math.round(r.height), w: Math.round(r.width), cls: (el.className || '').toString().slice(0, 45), txt: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 20) });
      }
      return res;
    });
    const small = meas.filter(m => m.h < 43.5 && m.w >= 43.5 && m.tag !== 'button');
    const smallAll = meas.filter(m => m.h < 43.5);
    if (smallAll.length) findings.push({ route, trigger: c.t, small: smallAll, measured: meas.length });
    await page.evaluate(() => {
      const cb = document.querySelector('[aria-label="Close"], [aria-label="Close menu"]');
      if (cb) cb.click();
    });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(500);
  }
}
fs.writeFileSync('verify-report-dialog-controls.json', JSON.stringify(findings, null, 1));
console.log(`surfaces with sub-44px controls: ${findings.length}`);
findings.forEach(f => { console.log(`\n${f.route}  [${f.trigger}] measured=${f.measured}`); f.small.forEach(s => console.log(`   <${s.tag}> h=${s.h} w=${s.w} "${s.txt}" ${s.cls}`)); });
await browser.close();
