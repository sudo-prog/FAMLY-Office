// diag-screenshot-refline.mjs — captures real screenshot evidence of the fixed chart label on
// the LIVE deployed URL, at 390x844 (the sweep's target viewport).
//
// Writes PNGs into the scratch dir (NOT the user's home) per the sweep's screenshot policy.
//
// Run: node diag/diag-screenshot-refline.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const PIN = process.env.PIN || '123456';
const OUT = process.env.SHOT_DIR || path.join(process.env.HOME || '', '.hermes/profiles/chief-of-staff/cache/scratch');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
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

await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(3000);

// scroll the Cumulative Balance card into view
await page.evaluate(() => {
  const h = [...document.querySelectorAll('h2,h3,div')].find(e => (e.textContent || '').trim() === 'Cumulative Balance');
  if (h) h.scrollIntoView({ block: 'center' });
});
await page.waitForTimeout(1200);

const card = await page.evaluate(() => {
  const t = [...document.querySelectorAll('g.recharts-reference-line text')].find(x => (x.textContent || '').trim() === 'Current');
  if (!t) return null;
  const svg = t.closest('svg');
  const card = svg.closest('[class*="rounded-xl"]') || svg;
  card.setAttribute('data-diag-card', '1');
  const b = t.getBBox();
  const vb = svg.viewBox.baseVal;
  return { glyphX: Math.round(b.x * 10) / 10, glyphW: Math.round(b.width * 10) / 10, viewBoxW: vb.width, fullyClipped: b.x >= vb.width - 0.5 };
});

const shot1 = path.join(OUT, 'fo-live-cashflow-390.png');
await page.screenshot({ path: shot1 });

let shot2 = null;
if (card) {
  shot2 = path.join(OUT, 'fo-live-cashflow-chart-390.png');
  await page.locator('[data-diag-card]').screenshot({ path: shot2 });
}

console.log('LIVE label geometry: ' + JSON.stringify(card));
console.log('full screenshot : ' + shot1);
console.log('chart screenshot: ' + shot2);
console.log(card && !card.fullyClipped ? 'LABEL_VISIBLE_ON_LIVE' : 'LABEL_STILL_CLIPPED');
await browser.close();
