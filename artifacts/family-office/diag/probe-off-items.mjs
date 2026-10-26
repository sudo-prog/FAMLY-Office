// probe-off-items.mjs — identify exactly WHICH elements the surfaces probe flagged as
// overflowing the 390px viewport, and whether they are genuinely visible to the user
// (i.e. not the off-canvas sidebar drawer, which sits at translateX(-100%)).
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
const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(700);

// On /assets the surfaces probe reported off=1 for the AI panel.
await page.goto(BASE + '/assets', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1600);
await page.evaluate(() => {
  const ai = [...document.querySelectorAll('button')].find(b => /^(ai|ai chat|quick ask)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
  if (ai) ai.click();
});
await page.waitForTimeout(1000);
const res = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (r.right > window.innerWidth + 1 || r.left < -1) {
      let a = el.parentElement, sc = false;
      while (a) { const ac = getComputedStyle(a); if (ac.overflowX === 'auto' || ac.overflowX === 'scroll') { sc = true; break; } a = a.parentElement; }
      if (sc) continue;
      // is it inside the off-canvas drawer?
      let p = el.parentElement, drawer = false;
      while (p) { if (p.classList && p.classList.contains('fo-sidebar')) { drawer = true; break; } p = p.parentElement; }
      out.push({ tag: el.tagName.toLowerCase(), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), inDrawer: drawer, cls: (el.className || '').toString().slice(0, 55), txt: (el.textContent || '').trim().slice(0, 25) });
    }
  }
  return out.slice(0, 12);
});
console.log('AI panel open on /assets — overflowing elements:');
console.log(JSON.stringify(res, null, 1));
await browser.close();
