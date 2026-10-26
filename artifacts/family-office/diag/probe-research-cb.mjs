// probe-research-cb.mjs — why does /research report 0 checkboxes while gate-deep saw 6?
// Dumps the actual DOM state of /research after the PIN unlock.
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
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
await page.goto(BASE + '/research', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const root = document.getElementById('root') || document.body;
  return {
    url: location.pathname,
    totalElements: document.querySelectorAll('*').length,
    inputs: document.querySelectorAll('input').length,
    checkboxes: document.querySelectorAll('input[type=checkbox]').length,
    buttons: document.querySelectorAll('button').length,
    rootChildren: root.children.length,
    rootHTMLlen: root.innerHTML.length,
    html: root.innerHTML.slice(0, 1500),
    ls: Object.keys(localStorage),
  };
});
console.log(JSON.stringify(info, null, 1));
await page.screenshot({ path: '/tmp/fo-research.png', fullPage: false });
await browser.close();
