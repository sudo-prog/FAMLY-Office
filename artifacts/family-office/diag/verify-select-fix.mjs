// verify-select-fix.mjs — LOCAL runtime proof that the entities.tsx 'Type *' <select>
// now measures >= 44px tall at 390x844 with the New Entity dialog open.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
const BASE = (process.env.TARGET_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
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
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(BASE + '/entities', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1800);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(800);
// open the New Entity dialog
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(x => /new entity/i.test((x.textContent || '').trim()));
  if (b) b.click();
});
await page.waitForTimeout(1200);
const m = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('select, input:not([type="hidden"]), textarea, button')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    out.push({ tag: el.tagName.toLowerCase(), h: Math.round(r.height), w: Math.round(r.width), cls: (el.className || '').toString().slice(0, 60), txt: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 18) });
  }
  return { controls: out, docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth) };
});
const selects = m.controls.filter(c => c.tag === 'select');
console.log(`dialog open. controls measured: ${m.controls.length}  docOverflow: ${m.docOverflow}`);
console.log('SELECTS:');
selects.forEach(s => console.log(`   h=${s.h} w=${s.w}  ${s.h >= 44 ? 'PASS' : 'FAIL'}  ${s.cls}`));
console.log('OTHER SUB-44px (non-select):');
m.controls.filter(c => c.tag !== 'select' && c.h < 43.5).slice(0, 10).forEach(s => console.log(`   <${s.tag}> h=${s.h} w=${s.w} "${s.txt}" ${s.cls}`));
const ok = selects.every(s => s.h >= 44) && m.docOverflow <= 2;
console.log(`\nSELECT_FIX: ${ok ? 'PASS' : 'FAIL'}   pageErrors=${errs.length}`);
await browser.close();
