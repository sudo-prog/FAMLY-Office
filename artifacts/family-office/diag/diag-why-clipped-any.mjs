// diag-why-clipped-any.mjs — identifies the single element that probe-w320.mjs reports as
// `clippedAny=1` on EVERY route at 320px (clippedInt=0, so it is not an interactive element).
// Is it a harmless decorative pulse ring, or is it TEXT/ACTION being cut off?
//
// Run: node diag/diag-why-clipped-any.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 320, PIN = process.env.PIN || '123456';

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) {
  await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await page.waitForTimeout(200);
}
await page.waitForTimeout(700);

for (const route of ['/', '/assets', '/settings']) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const info = await page.evaluate((vw) => {
    const clipperOf = (el) => {
      let p = el.parentElement;
      while (p && p !== document.body && p !== document.documentElement) {
        const cs = getComputedStyle(p);
        const ox = cs.overflowX;
        if (ox === 'auto' || ox === 'scroll') return { kind: 'scroll', tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 55) };
        if (ox === 'hidden' || ox === 'clip' || cs.overflow === 'hidden' || cs.overflow === 'clip') {
          const pr = p.getBoundingClientRect();
          if (pr.right <= vw + 1 && pr.left >= -1) return { kind: 'clip', tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 55), l: Math.round(pr.left), r: Math.round(pr.right) };
          return { kind: 'clip-offviewport', tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 55) };
        }
        p = p.parentElement;
      }
      return null;
    };
    const out = [];
    const seen = new Set();
    for (const el of document.querySelectorAll('*')) {
      if (el.closest('svg')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
      if (r.right <= vw + 1 && r.left >= -1) continue;
      const clip = clipperOf(el);
      if (!clip || clip.kind !== 'clip') continue;
      const key = el.tagName + '|' + (el.className || '').toString().slice(0, 40) + '|' + Math.round(r.right);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 70),
        txt: (el.textContent || '').trim().slice(0, 30),
        box: { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) },
        pos: cs.position,
        pointerEvents: cs.pointerEvents,
        ariaLabel: el.getAttribute('aria-label'),
        isInteractive: el.matches('button,a,[role=button],[role=tab],[role=option],[role=switch],[role=menuitem],input,select,textarea,summary,[cmdk-item]'),
        clipper: clip
      });
    }
    return out.slice(0, 6);
  }, VW);
  console.log(`\n=== ${route} @320 ===`);
  for (const i of info) console.log('  ' + JSON.stringify(i));
}
await browser.close();
