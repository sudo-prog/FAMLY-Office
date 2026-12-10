// diag-live-refline-proof.mjs — FINAL live proof that the "Current" chart label is actually
// rendered (pixels) on the DEPLOYED site.
//
// This is stronger than an eyeball check: it measures the deployed pixels directly.
//   1. Screenshot the chart SVG on the LIVE URL.
//   2. Hide ONLY the "Current" label, screenshot again.
//   3. If the two PNGs DIFFER -> the label paints real pixels -> it is visible to a user.
//      If they are IDENTICAL -> the label paints nothing -> still broken.
//   4. POSITIVE CONTROL: inject a control text and require the comparison to DETECT it,
//      so an "identical" result can never be mistaken for a broken probe.
//
// Run: node diag/live-refline-proof.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const PIN = process.env.PIN || '123456';
const OUT = process.env.SHOT_DIR || path.join(process.env.HOME || '', '.hermes/profiles/chief-of-staff/cache/scratch');
fs.mkdirSync(OUT, { recursive: true });

const same = (a, b) => fs.readFileSync(a).equals(fs.readFileSync(b));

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
await page.waitForTimeout(3200);

const found = await page.evaluate(() => {
  const t = [...document.querySelectorAll('g.recharts-reference-line text')].find(x => (x.textContent || '').trim() === 'Current');
  if (!t) return false;
  t.setAttribute('data-diag-label', '1');
  t.closest('svg').setAttribute('data-diag-target', '1');
  return true;
});
if (!found) { console.log('LIVE: "Current" label NOT PRESENT in DOM'); await browser.close(); process.exit(1); }

await page.locator('svg[data-diag-target]').scrollIntoViewIfNeeded();
await page.waitForTimeout(800);

const withPath = path.join(OUT, 'live-proof-with.png');
const withoutPath = path.join(OUT, 'live-proof-without.png');
const ctrlPath = path.join(OUT, 'live-proof-ctrl.png');

await page.locator('svg[data-diag-target]').screenshot({ path: withPath });
await page.evaluate(() => { const t = document.querySelector('[data-diag-label]'); if (t) t.style.visibility = 'hidden'; });
await page.waitForTimeout(300);
await page.locator('svg[data-diag-target]').screenshot({ path: withoutPath });
await page.evaluate(() => { const t = document.querySelector('[data-diag-label]'); if (t) t.style.visibility = ''; });

// positive control
await page.evaluate(() => {
  const svg = document.querySelector('svg[data-diag-target]');
  if (!svg) return;
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', '5'); t.setAttribute('y', '20'); t.setAttribute('font-size', '14');
  t.setAttribute('fill', '#ff0000'); t.textContent = 'CTRL'; t.setAttribute('data-diag-ctrl', '1');
  svg.appendChild(t);
});
await page.waitForTimeout(300);
await page.locator('svg[data-diag-target]').screenshot({ path: ctrlPath });

const labelPaints = !same(withPath, withoutPath);
const controlDetectable = !same(ctrlPath, withPath);
const geom = await page.evaluate(() => {
  const t = document.querySelector('[data-diag-label]');
  const b = t.getBBox();
  const vb = t.closest('svg').viewBox.baseVal;
  const r = t.getBoundingClientRect();
  return { glyphX: Math.round(b.x * 10) / 10, glyphW: Math.round(b.width * 10) / 10, viewBoxW: vb.width, screenLeft: Math.round(r.left), screenRight: Math.round(r.right) };
});

console.log('=== LIVE PROOF (deployed URL) ===');
console.log('  label geometry: ' + JSON.stringify(geom));
console.log('  label paints real pixels (hide => pixels change) : ' + labelPaints);
console.log('  positive control detectable                      : ' + controlDetectable);
console.log('  shot with label  : ' + withPath);
console.log('  shot without     : ' + withoutPath);
console.log('  shot with control: ' + ctrlPath);
console.log(labelPaints && controlDetectable ? 'LIVE_LABEL_RENDERS_CONFIRMED' : 'LIVE_LABEL_NOT_CONFIRMED');
await browser.close();
