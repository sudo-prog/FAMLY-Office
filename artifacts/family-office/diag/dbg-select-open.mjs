// diag/dbg-select-open.mjs — why does the audit-log Radix Select not expose role=option?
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
await page.goto(BASE + '/admin/audit-log', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const before = await page.evaluate(() => {
  const t = document.querySelector('button[role=combobox]');
  return { found: !!t, html: t ? t.outerHTML.slice(0, 220) : null, expanded: t ? t.getAttribute('aria-expanded') : null, options: document.querySelectorAll('[role=option]').length };
});
console.log('BEFORE', JSON.stringify(before, null, 2));

const loc = page.locator('button[role=combobox]');
const n = await loc.count();
console.log('locator count', n);
if (n) {
  await loc.first().scrollIntoViewIfNeeded().catch(() => {});
  await loc.first().click({ timeout: 4000 }).catch(e => console.log('click err:', e.message));
  await page.waitForTimeout(900);
}
const after = await page.evaluate(() => ({
  expanded: document.querySelector('button[role=combobox]')?.getAttribute('aria-expanded'),
  options: document.querySelectorAll('[role=option]').length,
  popper: document.querySelectorAll('[data-radix-popper-content-wrapper]').length,
  listbox: document.querySelectorAll('[role=listbox]').length,
  openState: document.querySelectorAll('[data-state=open]').length,
  portalRoot: document.querySelectorAll('[data-radix-portal]').length,
}));
console.log('AFTER ', JSON.stringify(after, null, 2));
if (after.options) {
  const opts = await page.evaluate(() => [...document.querySelectorAll('[role=option]')].map(o => { const r = o.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), txt: (o.textContent || '').trim().slice(0, 16) }; }));
  console.log('OPTIONS', JSON.stringify(opts));
}
await browser.close();
