// diag-control.mjs — WHY did P2/P3 not fire? Determine whether the gate is blind or the
// injected elements were simply outside the measured band / moved by a later injection.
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
  mk('input', 'position:fixed;top:200px;left:10px;width:20px;height:20px;z-index:99999', 'PROBE_INPUT');
  mk('div', 'position:fixed;top:300px;left:0;width:900px;height:40px;background:#f00;z-index:99999', 'PROBE_DIV');
  mk('button', 'position:fixed;top:400px;left:10px;width:20px;height:20px;z-index:99999', 'PROBE_BTN');
});

const info = await page.evaluate(() => {
  const out = [];
  for (const sel of ['[data-probe=PROBE_INPUT]', '[data-probe=PROBE_DIV]', '[data-probe=PROBE_BTN]']) {
    const el = document.querySelector(sel);
    if (!el) { out.push({ sel, missing: true }); continue; }
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    let chain = [], a = el.parentElement, clipped = null, clippedAt = null;
    while (a) {
      const acs = getComputedStyle(a);
      const ar = a.getBoundingClientRect();
      chain.push({ tag: a.tagName.toLowerCase(), ox: acs.overflowX, o: acs.overflow, l: Math.round(ar.left), r: Math.round(ar.right) });
      if ((acs.overflowX === 'hidden' || acs.overflowX === 'clip' || acs.overflow === 'hidden') && !clipped) { clipped = { tag: a.tagName.toLowerCase(), l: Math.round(ar.left), r: Math.round(ar.right) }; clippedAt = chain.length - 1; }
      a = a.parentElement;
    }
    out.push({ sel, rect: { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) }, pos: cs.position, display: cs.display, minH: cs.minHeight, offsetParent: el.offsetParent ? el.offsetParent.tagName.toLowerCase() : null, chain, clipped, clippedAt });
  }
  return { items: out, docOvf: document.documentElement.scrollWidth - document.documentElement.clientWidth, innerW: window.innerWidth, innerH: window.innerHeight };
});

console.log(JSON.stringify(info, null, 1));
await browser.close();
