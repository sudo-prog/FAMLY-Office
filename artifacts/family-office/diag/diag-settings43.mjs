// diag-settings43.mjs — locate EVERY button on /settings (and after opening each dialog) whose
// rendered height is 40..43px, with its text + className, so the 43px tap-target defect can be
// traced to its source line.
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(170); }
await page.waitForTimeout(700);

const find = () => page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('button,a,[role=button]')) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 200 || r.bottom < -200) continue;
    if (r.height >= 44 || r.height <= 30) continue;
    const cs = getComputedStyle(el);
    out.push({ tag: el.tagName.toLowerCase(), h: Math.round(r.height * 10) / 10, w: Math.round(r.width), minH: cs.minHeight, pad: cs.padding, lh: cs.lineHeight, fs: cs.fontSize, txt: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20), cls: String(el.getAttribute('class') || '').slice(0, 60) });
  }
  return out;
});

await page.goto(BASE + '/settings', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2200);
console.log('=== /settings (base) buttons h in (30,44) ===');
(await find()).forEach(x => console.log('  ' + JSON.stringify(x)));

// click every trigger and re-scan
const n = await page.evaluate(() => [...document.querySelectorAll('button,[role=button]')].filter(b => { const r = b.getBoundingClientRect(); const t = (b.getAttribute('aria-label') || b.textContent || '').trim(); return t && r.width > 0 && !b.disabled && b.getAttribute('aria-expanded') !== 'true'; }).length);
for (let i = 0; i < Math.min(n, 12); i++) {
  const label = await page.evaluate((idx) => {
    const btns = [...document.querySelectorAll('button,[role=button]')].filter(b => { const r = b.getBoundingClientRect(); const t = (b.getAttribute('aria-label') || b.textContent || '').trim(); return t && r.width > 0 && !b.disabled && b.getAttribute('aria-expanded') !== 'true'; });
    if (!btns[idx]) return null; btns[idx].click(); return (btns[idx].getAttribute('aria-label') || btns[idx].textContent || '').trim().slice(0, 24);
  }, i);
  if (!label) break;
  await page.waitForTimeout(500);
  const f = await find();
  if (f.length) { console.log('=== after clicking "' + label + '" ==='); f.forEach(x => console.log('  ' + JSON.stringify(x))); }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(250);
}
await browser.close();
