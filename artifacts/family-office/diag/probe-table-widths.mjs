// probe-table-widths.mjs — measures every <table>'s scrollWidth vs clientWidth and its
// nearest scrollable/clipped ancestor, on /report and /report/export-pdf at 390x844.
// Detects the class of defect where a nowrap table is NOT wrapped in overflow-x-auto.
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const ROUTES = ['/report', '/report/export-pdf', '/transactions', '/vault', '/entities', '/assets'];
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(170); }
await page.waitForTimeout(700);
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const res = await page.evaluate(() => {
    const out = [];
    for (const t of document.querySelectorAll('table')) {
      const r = t.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) continue;
      // nearest ancestor that scrolls or clips
      let a = t.parentElement, scrollAncestor = null, clipAncestor = null;
      while (a) { const cs = getComputedStyle(a); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && !scrollAncestor) scrollAncestor = { tag: a.tagName.toLowerCase(), cls: (a.getAttribute('class') || '').slice(0, 50) }; if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflow === 'hidden') && !clipAncestor) clipAncestor = { tag: a.tagName.toLowerCase(), cls: (a.getAttribute('class') || '').slice(0, 50) }; a = a.parentElement; }
      out.push({ sw: t.scrollWidth, cw: Math.round(r.width), w: Math.round(r.width), h: Math.round(r.height), scrollAncestor, clipAncestor });
    }
    return { tables: out, docOvf: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  const bad = res.tables.filter(t => t.sw > t.cw + 1 && !t.scrollAncestor);
  console.log(route.padEnd(22) + ' tables=' + res.tables.length + ' docOvf=' + res.docOvf + ' UNWRAPPED_OVERFLOW=' + bad.length);
  bad.slice(0, 5).forEach(t => console.log('    sw=' + t.sw + ' cw=' + t.cw + ' clipAncestor=' + JSON.stringify(t.clipAncestor)));
}
await browser.close();
