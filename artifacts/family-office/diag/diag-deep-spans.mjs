// diag-deep-spans.mjs — are gate-deep's smallTaps real tap targets or Recharts tick labels?
// For each flagged <span class="inline">, walk up and report the nearest interactive ancestor
// and whether it sits inside a chart (svg/recharts-surface) or is a genuine control.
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
await page.waitForTimeout(2500);

const res = await page.evaluate(() => {
  const SEL = 'button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item],.tab';
  const flagged = [];
  for (const el of document.querySelectorAll('*')) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 80 || r.bottom < -80) continue;
    const cs = getComputedStyle(el);
    const isInteractive = el.matches(SEL) || cs.cursor === 'pointer';
    if (!isInteractive) continue;
    const childInteractive = [...el.children].some(c => (c.matches(SEL) || getComputedStyle(c).cursor === 'pointer') && !c.closest('svg'));
    if (childInteractive) continue;
    if (r.width >= 44 && r.height >= 44) continue;
    // describe the chain
    const chain = [];
    let a = el;
    for (let i = 0; i < 6 && a; i++) { chain.push(a.tagName.toLowerCase() + (a.getAttribute && a.getAttribute('class') ? '.' + String(a.getAttribute('class')).slice(0, 30) : '')); a = a.parentElement; }
    flagged.push({ tag: el.tagName.toLowerCase(), cls: String(el.getAttribute('class') || '').slice(0, 40), txt: (el.textContent || '').trim().slice(0, 18), w: Math.round(r.width), h: Math.round(r.height), inSvg: !!el.closest('svg'), inRecharts: !!el.closest('.recharts-wrapper,.recharts-surface,svg'), chain });
  }
  const byTag = {};
  flagged.forEach(f => byTag[f.tag] = (byTag[f.tag] || 0) + 1);
  const inRechartsCount = flagged.filter(f => f.inRecharts).length;
  return { totalFlagged: flagged.length, byTag, inRechartsCount, samples: flagged.slice(0, 8) };
});

console.log('total flagged small taps: ' + res.totalFlagged);
console.log('by tag: ' + JSON.stringify(res.byTag));
console.log('inside a chart (svg/recharts): ' + res.inRechartsCount + '/' + res.totalFlagged);
console.log('samples:');
res.samples.forEach(s => console.log('  ' + JSON.stringify(s)));
await browser.close();
