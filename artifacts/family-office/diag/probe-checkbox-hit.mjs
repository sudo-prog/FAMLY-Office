// probe-checkbox-hit.mjs — measures the REAL hit area of the 13x13 checkbox inputs:
// the input AND its enclosing <label> (the actual tap target), at 390x844.
// NOTE: /research's checkboxes live inside a `showOptions` collapsible, so it is opened first.
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const ROUTES = ['/home-office', '/research'];
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) {
  for (const d of PIN) { await page.evaluate((x) => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(200); }
  await page.waitForTimeout(800);
}
await page.waitForTimeout(800);
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  // open the "Research options & depth" collapsible (and any other disclosure) so hidden
  // checkboxes become visible in the DOM — the scan only measures VISIBLE elements.
  await page.evaluate(() => {
    for (const b of [...document.querySelectorAll('button')]) {
      const t = (b.getAttribute('aria-label') || b.textContent || '').trim().toLowerCase();
      if (/option|expand|more|show|filter|sort|add|new|settings/i.test(t)) {
        const r = b.getBoundingClientRect(); if (r.width > 0 && r.height > 0) b.click();
      }
    }
  });
  await page.waitForTimeout(900);
  const res = await page.evaluate(() => {
    const out = [];
    for (const inp of document.querySelectorAll('input[type=checkbox]')) {
      const ir = inp.getBoundingClientRect();
      if (ir.width <= 0 || ir.height <= 0) continue;
      const lbl = inp.closest('label');
      const lr = lbl ? lbl.getBoundingClientRect() : null;
      const hit = lr && lr.width > ir.width ? lr : ir;
      out.push({
        input: { w: Math.round(ir.width * 10) / 10, h: Math.round(ir.height * 10) / 10 },
        label: lr ? { w: Math.round(lr.width), h: Math.round(lr.height * 10) / 10, cls: (lbl.className || '').slice(0, 110) } : null,
        hitW: Math.round(hit.width), hitH: Math.round(hit.height * 10) / 10,
        text: ((lbl && lbl.textContent) || '').trim().slice(0, 40),
      });
    }
    return { out, cbs: document.querySelectorAll('input[type=checkbox]').length };
  });
  console.log('=== ' + route + ' — checkboxes=' + res.cbs);
  res.out.forEach((c, i) => console.log('  #' + i + ' input ' + c.input.w + 'x' + c.input.h + ' | LABEL ' + (c.label ? c.label.w + 'x' + c.label.h : 'NONE') + ' | HIT ' + c.hitW + 'x' + c.hitH + ' | "' + c.text + '"'));
  await page.screenshot({ path: '/tmp/fo-hit' + route.replace(/\//g, '_') + '.png' });
}
await browser.close();
