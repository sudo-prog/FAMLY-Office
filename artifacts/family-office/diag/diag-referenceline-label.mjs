// diag-referenceline-label.mjs — adjudicates the /projections/cash-flow Recharts
// ReferenceLine label candidate flagged by diag-surface-overflow.mjs.
//
// The probe reported: <tspan> box=357->393 (w=36) while the parent <svg> box is 33->357.
// The svg computes overflow:hidden => the label text is clipped by the SVG viewport.
// Question: is the label VISIBLE to a user, or fully clipped away?
//
// Method (decisive, no guesswork):
//   1. SVG user-space bbox of the <text> vs the <svg> viewBox width -> is the glyph run
//      outside the viewport in user space?
//   2. PIXEL TEST: screenshot the svg region, then compare pixels at the label's screen
//      position against the same pixels with the label hidden. If they are IDENTICAL, the
//      label renders nothing -> fully clipped -> a REAL defect (content lost).
//      If they DIFFER, the label is visible -> not a defect.
//   3. Positive control: inject a known-visible text label and prove the pixel test can
//      detect a difference (so a "no difference" result is meaningful, not a broken probe).
//
// Run: TARGET_URL=<live> node diag/diag-referenceline-label.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';

function resolveLaunch() {
  const d = chromium.executablePath();
  if (fs.existsSync(d)) return { executablePath: d };
  const cache = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  let fb = null;
  try {
    for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = path.join(cache, dir, rel);
        if (fs.existsSync(p)) { fb = p; break; }
      }
      if (fb) break;
    }
  } catch {}
  if (fb) return { executablePath: fb };
  try { execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], { stdio: 'inherit' }); } catch {}
  return { executablePath: chromium.executablePath() };
}

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const OUT = process.env.SHOT_DIR || path.join(process.env.HOME || '', '.hermes/profiles/chief-of-staff/cache/scratch');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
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
await page.waitForTimeout(800);

await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2600);

const geom = await page.evaluate(() => {
  const out = [];
  for (const svg of document.querySelectorAll('svg')) {
    const sr = svg.getBoundingClientRect();
    if (sr.width <= 0 || sr.height <= 0) continue;
    const texts = [...svg.querySelectorAll('text.recharts-reference-line-label, g.recharts-reference-line text, text')];
    for (const t of texts) {
      const r = t.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      let bbox = null;
      try { const b = t.getBBox(); bbox = { x: b.x, y: b.y, w: b.width, h: b.height }; } catch {}
      out.push({
        text: (t.textContent || '').trim().slice(0, 24),
        cls: String(t.getAttribute('class') || ''),
        screen: { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
        bbox,
        svg: { l: Math.round(sr.left), r: Math.round(sr.right), t: Math.round(sr.top), b: Math.round(sr.bottom), w: Math.round(sr.width), h: Math.round(sr.height) },
        viewBox: svg.getAttribute('viewBox'),
        svgOverflow: getComputedStyle(svg).overflow,
        parentG: t.closest('g') ? String(t.closest('g').getAttribute('class') || '') : ''
      });
    }
  }
  return out;
});
console.log('=== ReferenceLine label geometry ===');
for (const g of geom) console.log(JSON.stringify(g));

// ---- pixel test on the reference-line label ----
const target = geom.find(g => /current/i.test(g.text) && g.parentG.includes('reference-line')) || geom.find(g => g.parentG.includes('reference-line'));
if (!target) {
  console.log('NO_REFERENCE_LINE_LABEL_FOUND');
  await browser.close();
  process.exit(0);
}

const svgSel = await page.evaluate((t) => {
  // locate the svg containing the label
  const el = [...document.querySelectorAll('text')].find(x => (x.textContent || '').trim() === t);
  const svg = el ? el.closest('svg') : null;
  if (!svg) return null;
  svg.setAttribute('data-diag-target', '1');
  return 'svg[data-diag-target]';
}, target.text);

const clip = {
  x: Math.max(0, Math.floor(target.svg.l)),
  y: Math.max(0, Math.floor(target.svg.t)),
  width: Math.min(VW, Math.ceil(target.svg.r)) - Math.max(0, Math.floor(target.svg.l)),
  height: Math.min(844, Math.ceil(target.svg.b)) - Math.max(0, Math.floor(target.svg.t))
};
if (clip.width <= 0 || clip.height <= 0) {
  console.log('BAD_CLIP_RECT ' + JSON.stringify(clip));
  await browser.close();
  process.exit(0);
}

const shotWith = path.join(OUT, 'diag-refline-with.png');
const shotWithout = path.join(OUT, 'diag-refline-without.png');
await page.locator(svgSel).screenshot({ path: shotWith });
// hide the label, then re-shoot the same element
await page.evaluate(() => {
  for (const t of document.querySelectorAll('g.recharts-reference-line text, text.recharts-reference-line-label')) t.setAttribute('data-diag-hidden', '1'), t.style.visibility = 'hidden';
});
await page.waitForTimeout(250);
await page.locator(svgSel).screenshot({ path: shotWithout });
await page.evaluate(() => {
  for (const t of document.querySelectorAll('[data-diag-hidden]')) t.style.visibility = '';
});

// ---- POSITIVE CONTROL: inject a definitely-visible text and prove the pixel test fires ----
await page.evaluate(() => {
  const svg = document.querySelector('svg[data-diag-target]');
  if (!svg) return;
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', '5'); t.setAttribute('y', '20');
  t.setAttribute('font-size', '14'); t.setAttribute('fill', '#ff0000');
  t.textContent = 'CTRL';
  t.setAttribute('data-diag-ctrl', '1');
  svg.appendChild(t);
});
await page.waitForTimeout(250);
const shotCtrl = path.join(OUT, 'diag-refline-ctrl.png');
await page.locator(svgSel).screenshot({ path: shotCtrl });
await page.evaluate(() => { for (const t of document.querySelectorAll('[data-diag-ctrl]')) t.remove(); });

console.log('\n=== shots ===');
console.log('with   : ' + shotWith);
console.log('without: ' + shotWithout);
console.log('ctrl   : ' + shotCtrl);
console.log('PIXEL_ANALYSIS_REQUIRED');
await browser.close();
