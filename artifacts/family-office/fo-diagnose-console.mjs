// fo-diagnose-console.mjs — print the actual console errors on failing routes
import { chromium } from 'playwright';
import fs from 'fs';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const ROUTES = ['/entities/1/tax', '/estate'];

const browser = await chromium.launch({ headless: true });

// Unlock PIN once
const u = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const up = await u.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) {
  for (const d of PIN) {
    await up.evaluate((x) => {
      const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x);
      if (b) b.click();
    }, d);
    await up.waitForTimeout(200);
  }
  await up.waitForTimeout(800);
}
await up.waitForTimeout(800);
await u.storageState({ path: 'state-diagnose.json' });
await u.close();

for (const route of ROUTES) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state-diagnose.json' });
  const page = await ctx.newPage();
  const messages = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') messages.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', e => messages.push('[pageerror] ' + e.message));
  page.on('requestfailed', r => messages.push('[requestfailed] ' + r.url() + ' :: ' + (r.failure()?.errorText ?? '')));
  page.on('response', r => { if (r.status() >= 400) messages.push(`[http ${r.status()}] ${r.url()}`); });
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch (e) {}
  await page.waitForTimeout(3500);
  console.log(`\n===== ${route} =====`);
  for (const m of messages) console.log('  ' + m);
  if (!messages.length) console.log('  (no console errors/warnings)');
  await ctx.close();
}

await browser.close();