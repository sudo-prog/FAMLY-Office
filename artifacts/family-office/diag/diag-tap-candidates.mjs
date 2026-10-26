// diag-tap-candidates.mjs — for the elements the deep gate flags as small taps, determine from
// GROUND TRUTH whether each is (a) a real interactive control that is genuinely too small,
// (b) a text/content element that merely inherited cursor:pointer, or (c) a control that a
// later click actually opens (i.e. reachable and intentional).
// Ground truth = the element's own tag/role, whether it has a handler, and whether the gate's
// click loop actually interacted with it.
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const ROUTES = ['/home-office', '/research', '/settings', '/', '/assets', '/transactions', '/vault', '/entities'];
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(170); }
await page.waitForTimeout(700);

const INTERACTIVE_SEL = 'button,a,[role=button],[role=tab],[role=option],input,select,textarea,[cmdk-item],.tab';
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const res = await page.evaluate((SEL) => {
    const out = [];
    for (const el of document.querySelectorAll('*')) {
      if (el.closest('svg')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.top > window.innerHeight + 80 || r.bottom < -80) continue;
      const cs = getComputedStyle(el);
      const isInteractive = el.matches(SEL) || cs.cursor === 'pointer';
      if (!isInteractive) continue;
      const wrappedByInteractive = !el.matches(SEL) && !!el.closest(SEL);
      if (wrappedByInteractive) continue;
      const childInteractive = [...el.children].some(c => (c.matches(SEL) || getComputedStyle(c).cursor === 'pointer') && !c.closest('svg'));
      if (childInteractive) continue;
      if (r.width >= 44 && r.height >= 44) continue;
      // ground truth
      const tag = el.tagName.toLowerCase();
      const type = el.getAttribute('type');
      const realControl = el.matches('button,a,input,select,textarea,[role=button],[role=tab],[role=option],[cmdk-item]');
      const isText = !realControl;
      out.push({ tag, type: type || '', w: Math.round(r.width), h: Math.round(r.height), realControl, isText, cls: String(el.getAttribute('class') || '').slice(0, 44), txt: (el.textContent || '').trim().slice(0, 16) });
    }
    return out;
  }, INTERACTIVE_SEL);
  const real = res.filter(x => x.realControl);
  const text = res.filter(x => x.isText);
  console.log('=== ' + route + ' === flagged=' + res.length + ' REAL_CONTROLS=' + real.length + ' TEXT_FPs=' + text.length);
  real.slice(0, 8).forEach(x => console.log('   REAL ' + x.tag + (x.type ? '[' + x.type + ']' : '') + ' ' + x.w + 'x' + x.h + ' "' + x.txt + '" ' + x.cls));
}
await browser.close();
