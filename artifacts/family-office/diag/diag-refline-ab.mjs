// diag-refline-ab.mjs — runtime A/B test of the ReferenceLine label fix, on the LIVE page.
//
// ROOT CAUSE (from recharts 2.15.4 lib/component/Label.js getAttrsOfCartesianLabel):
//   position 'right'      -> x = x + width + offset, textAnchor = 'start'  => the glyph run
//                            starts AT the plot's right edge and extends PAST it. The svg's
//                            viewBox is exactly the plot width and overflow is hidden, so the
//                            entire label is clipped away and renders NOTHING.
//   position 'insideRight' -> x = x + width - offset, textAnchor = 'end'    => the glyph run
//                            ENDS at (right edge - offset) and is fully inside the viewBox.
//
// This probe mutates ONLY the DOM (no source change) to PROVE which position renders visibly,
// before any source edit is made. It measures the rendered glyph run against the svg viewBox
// AND pixel-tests that the glyphs actually paint.
//
// POSITIVE CONTROL: inject a control text and require the pixel test to detect it.
//
// Run: node diag/diag-refline-ab.mjs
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
await page.waitForTimeout(2800);

// locate the label + its svg
await page.evaluate(() => {
  const t = [...document.querySelectorAll('g.recharts-reference-line text')].find(x => (x.textContent || '').trim() === 'Current');
  if (!t) return;
  const svg = t.closest('svg');
  svg.setAttribute('data-diag-target', '1');
  t.setAttribute('data-diag-label', '1');
});
await page.locator('svg[data-diag-target]').scrollIntoViewIfNeeded();
await page.waitForTimeout(500);

const measure = () => page.evaluate(() => {
  const t = document.querySelector('[data-diag-label]');
  const svg = document.querySelector('svg[data-diag-target]');
  if (!t || !svg) return null;
  const b = t.getBBox();
  const vb = svg.viewBox.baseVal;
  const fullyOutside = b.x >= vb.width - 0.5 || b.x + b.width <= 0.5 || b.y >= vb.height - 0.5 || b.y + b.height <= 0.5;
  const partial = !fullyOutside && (b.x + b.width > vb.width + 0.5 || b.x < -0.5);
  return { glyph: { x: Math.round(b.x * 10) / 10, w: Math.round(b.width * 10) / 10 }, viewBoxW: vb.width, fullyOutside, partial };
});

const shot = async (name) => {
  const p = path.join(OUT, `refline-ab-${name}.png`);
  await page.locator('svg[data-diag-target]').screenshot({ path: p });
  return p;
};

console.log('=== A) CURRENT (position "right") ===');
const aGeom = await measure();
const aShot = await shot('right');
console.log('  geom: ' + JSON.stringify(aGeom));

// hide the label, shoot -> if identical, the label painted NOTHING
await page.evaluate(() => { const t = document.querySelector('[data-diag-label]'); if (t) t.style.visibility = 'hidden'; });
await page.waitForTimeout(250);
const aHidden = await shot('right-hidden');
await page.evaluate(() => { const t = document.querySelector('[data-diag-label]'); if (t) t.style.visibility = ''; });
const aDiff = !fs.readFileSync(aShot).equals(fs.readFileSync(aHidden));
console.log('  pixels differ when label hidden = ' + aDiff + '  => ' + (aDiff ? 'label IS visible' : 'label paints NOTHING (fully clipped)'));

console.log('\n=== B) CANDIDATE (position "insideRight") ===');
await page.evaluate(() => {
  const t = document.querySelector('[data-diag-label]');
  if (!t) return;
  // mimic recharts insideRight: x = plotRight - offset, textAnchor = end
  const svg = t.closest('svg');
  const vb = svg.viewBox.baseVal;
  t.setAttribute('x', String(vb.width - 5));
  t.setAttribute('text-anchor', 'end');
});
await page.waitForTimeout(400);
const bGeom = await measure();
const bShot = await shot('insideRight');
await page.evaluate(() => { const t = document.querySelector('[data-diag-label]'); if (t) t.style.visibility = 'hidden'; });
await page.waitForTimeout(250);
const bHidden = await shot('insideRight-hidden');
await page.evaluate(() => { const t = document.querySelector('[data-diag-label]'); if (t) t.style.visibility = ''; });
const bDiff = !fs.readFileSync(bShot).equals(fs.readFileSync(bHidden));
console.log('  geom: ' + JSON.stringify(bGeom));
console.log('  pixels differ when label hidden = ' + bDiff + '  => ' + (bDiff ? 'label IS visible' : 'label paints NOTHING'));

console.log('\n=== C) POSITIVE CONTROL (inject visible text) ===');
await page.evaluate(() => {
  const svg = document.querySelector('svg[data-diag-target]');
  if (!svg) return;
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', '5'); t.setAttribute('y', '20'); t.setAttribute('font-size', '14');
  t.setAttribute('fill', '#ff0000'); t.textContent = 'CTRL'; t.setAttribute('data-diag-ctrl', '1');
  svg.appendChild(t);
});
await page.waitForTimeout(250);
const cShot = await shot('ctrl');
await page.evaluate(() => { for (const t of document.querySelectorAll('[data-diag-ctrl]')) t.remove(); });
const cDiff = !fs.readFileSync(cShot).equals(fs.readFileSync(bShot));
console.log('  control detectable = ' + cDiff);

console.log('\n=== VERDICT ===');
console.log('  current(right)      paintsNothing=' + !aDiff + ' fullyOutside=' + (aGeom && aGeom.fullyOutside));
console.log('  candidate(insideRight) paintsSomething=' + bDiff + ' fullyOutside=' + (bGeom && bGeom.fullyOutside));
console.log('  control detectable  = ' + cDiff);
console.log('  shots: ' + aShot + ' | ' + bShot);
console.log(!aDiff && bDiff && cDiff ? 'FIX_CONFIRMED_INSIDE_RIGHT' : 'NEEDS_FURTHER_WORK');
await browser.close();
