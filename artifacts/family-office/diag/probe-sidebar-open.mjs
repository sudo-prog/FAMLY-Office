// probe-sidebar-open.mjs — open the mobile sidebar drawer at 390x844 and measure
// whether the "Family Office" wordmark is actually truncated (overflow-hidden cut),
// plus measure the open-drawer nav link tap heights.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
function resolveLaunch() {
  const d = chromium.executablePath();
  if (fs.existsSync(d)) return { executablePath: d };
  const cache = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  let fb = null;
  try { for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) { for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) { const p = path.join(cache, dir, rel); if (fs.existsSync(p)) { fb = p; break; } } if (fb) break; } } catch {}
  return { executablePath: fb || chromium.executablePath() };
}
const PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(700);

// open sidebar
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].filter(el => /menu|sidebar|drawer|navigation|nav/i.test((el.getAttribute('aria-label') || el.textContent || '')) && el.getBoundingClientRect().width > 0);
  if (b[0]) b[0].click();
});
await page.waitForTimeout(700);

const r = await page.evaluate(() => {
  const aside = document.querySelector('.fo-sidebar');
  if (!aside) return { err: 'no aside' };
  const ar = aside.getBoundingClientRect();
  const word = [...aside.querySelectorAll('span')].find(s => (s.textContent || '').trim() === 'Family Office');
  const logoWrap = word ? word.parentElement : null;
  const out = { asideW: Math.round(ar.width), asideX: Math.round(ar.x), scrollW: aside.scrollWidth, clientW: aside.clientWidth };
  if (word) {
    const wr = word.getBoundingClientRect();
    out.wordmark = { w: Math.round(wr.width), x: Math.round(wr.x), right: Math.round(wr.right), visible: wr.width > 0 && wr.right <= window.innerWidth + 1, truncated: logoWrap ? (logoWrap.scrollWidth - logoWrap.clientWidth) : null };
  } else out.wordmark = null;
  // nav links
  const links = [...aside.querySelectorAll('a, button')].map(a => { const r = a.getBoundingClientRect(); return { t: (a.textContent || '').trim().slice(0, 18), w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x) }; }).filter(l => l.w > 0);
  out.navCount = links.length;
  out.smallNav = links.filter(l => l.h < 43.5 || l.w < 43.5).slice(0, 8);
  out.offscreenRight = links.filter(l => l.x + l.w > window.innerWidth + 1).map(l => l.t);
  return out;
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
