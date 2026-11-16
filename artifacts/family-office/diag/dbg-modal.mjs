// diag/dbg-modal.mjs — identify the full-screen modal that covers /admin/audit-log.
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const up = await ctx.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) {
  await up.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await up.waitForTimeout(170);
}
await up.waitForTimeout(700);
await ctx.storageState({ path: 'diag/state.json' });
await up.close();

const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'diag/state.json' });
const page = await c.newPage();
for (const route of ['/admin/audit-log', '/', '/settings']) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    const modal = document.querySelector('.fixed.inset-0.z-\\[100\\]') || [...document.querySelectorAll('div')].find(d => { const cs = getComputedStyle(d); return cs.position === 'fixed' && cs.inset === '0px' && d.getBoundingClientRect().height > 700; });
    const modalTxt = modal ? modal.innerText.replace(/\s+/g, ' ').slice(0, 400) : null;
    const bodyTxt = (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 300);
    return {
      modalPresent: !!modal,
      modalText: modalTxt,
      modalButtons: modal ? [...modal.querySelectorAll('button')].map(b => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 30)).filter(Boolean) : [],
      h1: (document.querySelector('h1')?.textContent || '').trim().slice(0, 60),
      bodyHead: bodyTxt,
    };
  });
  console.log('ROUTE ' + route);
  console.log(JSON.stringify(info, null, 2));
  console.log('---');
}
await browser.close();
