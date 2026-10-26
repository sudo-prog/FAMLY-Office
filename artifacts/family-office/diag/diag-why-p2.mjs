// diag-why-p2.mjs — why does the injected 900px absolute div still not appear in `off`?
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
await page.goto(BASE + '/assets', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2000);
await page.evaluate(() => {
  const mk = (tag, style, text) => { const el = document.createElement(tag); el.setAttribute('style', style); el.textContent = text; el.setAttribute('data-probe', text); document.body.appendChild(el); };
  mk('div', 'position:absolute;top:40px;left:0;width:900px;height:40px;background:#f00;z-index:99999', 'overflow-probe');
});
const res = await page.evaluate((vw) => {
  const el = document.querySelector('[data-probe=overflow-probe]');
  const inScroll = (el) => { let p = el.parentElement; while (p) { const cs = getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().width <= vw + 1) return { tag: p.tagName.toLowerCase(), ox: cs.overflowX, w: Math.round(p.getBoundingClientRect().width) }; p = p.parentElement; } return false; };
  const r = el.getBoundingClientRect();
  const walkLog = [];
  const walk = (el) => {
    const cs = getComputedStyle(el);
    const rr = el.getBoundingClientRect();
    if (rr.width > 0 && rr.height > 0 && rr.right > vw + 1) walkLog.push({ tag: el.tagName.toLowerCase(), txt: (el.textContent || '').trim().slice(0, 10), right: Math.round(rr.right), offParent: el.offsetParent ? el.offsetParent.tagName.toLowerCase() : null, inScroll: !!inScroll(el), ox: cs.overflowX, pos: cs.position });
    for (const c of el.children) walk(c);
  };
  walk(document.body);
  return { rect: { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }, offsetParent: el.offsetParent ? el.offsetParent.tagName.toLowerCase() : null, inScroll: inScroll(el), walkLog: walkLog.slice(0, 25) };
}, VW);
console.log(JSON.stringify(res, null, 1));
await browser.close();
