// probe-taps-real.mjs — REAL tap-target audit at 390x844 on LIVE.
// Ignores SVG/pseudo geometry; measures the HIT AREA of each interactive element via
// elementFromPoint() at points offset from the centre (a 44px invisible hit area
// registers, a 16px visible one does not). This is the MOBILE-UI-STANDARD T-1 test
// that getBoundingClientRect alone cannot do.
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
  try { for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) { for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) { const p = path.join(cache, dir, rel); if (fs.existsSync(p)) { fb = p; break; } } if (fb) break; } } catch {}
  return { executablePath: fb || chromium.executablePath() };
}
const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = [];
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(700);

const out = {};
for (const route of ROUTES) {
  errs.length = 0;
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1700);
  const res = await page.evaluate(() => {
    const sel = 'button, a[href], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="switch"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea, [cmdk-item], summary';
    const bad = [], ok = [];
    const seen = new Set();
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
      // skip elements inside a hidden (off-canvas) sidebar
      let a = el.parentElement, hiddenDrawer = false;
      while (a) { if (a.classList && a.classList.contains('fo-sidebar')) { const ar = a.getBoundingClientRect(); if (ar.width < 5) hiddenDrawer = true; break; } a = a.parentElement; }
      if (hiddenDrawer) continue;
      // hit-area probe: walk outward from centre, find farthest point still resolving to el (or its descendant)
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let maxD = 0;
      for (let d = 1; d <= 40; d++) {
        const pts = [[d, 0], [-d, 0], [0, d], [0, -d], [d * .7, d * .7], [-d * .7, -d * .7], [d * .7, -d * .7], [-d * .7, d * .7]];
        let any = false;
        for (const [dx, dy] of pts) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
          const hit = document.elementFromPoint(x, y);
          if (hit && (hit === el || el.contains(hit) || hit.contains(el))) { any = true; break; }
        }
        if (any) maxD = d; else break;
      }
      const hit = Math.max(r.width, r.height) + 2 * maxD;
      const rec = { tag: el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height), hit: Math.round(hit), cls: (el.className || '').toString().slice(0, 50), txt: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 20) };
      if (hit < 43.5) bad.push(rec); else ok.push(rec);
    }
    return { ok: ok.length, bad };
  });
  out[route] = { ...res, consoleErrs: errs.length };
}
fs.writeFileSync('verify-report-taps-real.json', JSON.stringify(out, null, 1));
let badRoutes = 0;
for (const [r, v] of Object.entries(out)) {
  const t = v.bad.length + v.consoleErrs;
  if (t > 0) { badRoutes++; console.log(`FLAG ${r}  ok=${v.ok} badHits=${v.bad.length} consoleErrs=${v.consoleErrs}`); v.bad.slice(0, 8).forEach(b => console.log(`     ${b.tag} box=${b.w}x${b.h} HIT=${b.hit} "${b.txt}" ${b.cls}`)); }
}
console.log(`\nROUTES=${ROUTES.length} FLAGGED=${badRoutes}`);
await browser.close();
