// diag-report-clipped.mjs — identify the EXACT clipped table on /report (default "general" tab)
// and check every report tab by clicking each tab trigger, measuring scrollWidth vs clientWidth.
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
await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const measure = () => page.evaluate(() => {
  const out = [];
  for (const t of document.querySelectorAll('table')) {
    const r = t.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) continue;
    let a = t.parentElement, scrollAncestor = null, clipAncestor = null;
    while (a) {
      const cs = getComputedStyle(a);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && !scrollAncestor) scrollAncestor = { tag: a.tagName.toLowerCase(), cls: String(a.getAttribute('class') || '').slice(0, 50) };
      if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflow === 'hidden') && !clipAncestor) clipAncestor = { tag: a.tagName.toLowerCase(), cls: String(a.getAttribute('class') || '').slice(0, 50) };
      a = a.parentElement;
    }
    const head = t.querySelector('th') ? t.querySelector('th').textContent.trim().slice(0, 24) : '';
    out.push({ sw: t.scrollWidth, cw: Math.round(r.width), head, scrollAncestor, clipAncestor });
  }
  return out;
});

// click each report tab trigger in turn
const tabs = await page.evaluate(() => [...document.querySelectorAll('button')].map((b, i) => ({ i, t: (b.textContent || '').trim().slice(0, 20) })).filter(x => x.t));
for (const tab of tabs.slice(0, 6)) {
  await page.evaluate((i) => { const b = [...document.querySelectorAll('button')][i]; if (b) b.click(); }, tab.i);
  await page.waitForTimeout(1200);
  const res = await measure();
  const bad = res.filter(t => t.sw > t.cw + 1 && !t.scrollAncestor);
  console.log('TAB "' + tab.t + '" tables=' + res.length + ' CLIPPED=' + bad.length);
  bad.forEach(t => console.log('    sw=' + t.sw + ' cw=' + t.cw + ' firstTh="' + t.head + '" clipAncestor=' + JSON.stringify(t.clipAncestor)));
}
await browser.close();
