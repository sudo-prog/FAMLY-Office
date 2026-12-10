// diag-referenceline-label-v2.mjs — PIXEL proof of the /projections/cash-flow ReferenceLine
// label candidate, plus a desktop-vs-mobile comparison.
//
// Candidate (from diag-surface-overflow.mjs): the Recharts <ReferenceLine> label "Current" on the
// cash-flow AreaChart sits at SVG user-space x=324..360.38 while the svg viewBox is "0 0 324 350"
// and the svg computes overflow:hidden => the glyph run is entirely OUTSIDE the visible viewport,
// i.e. the annotation is clipped away and the user sees an unlabelled dashed line.
//
// Proof plan (all falsifiable):
//   A. scroll the chart into view, screenshot the svg element, then screenshot it again with the
//      label hidden. Compare the pixel buffers -> IDENTICAL means the label renders NOTHING.
//   B. POSITIVE CONTROL: inject a red "CTRL" text inside the same svg and prove the pixel
//      comparison DETECTS a difference -> a "no difference" result is meaningful.
//   C. Compare 390px (mobile) vs 1280px (desktop) -> is this a mobile-only regression?
//
// Run: node diag/diag-referenceline-label-v2.mjs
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
const PIN = process.env.PIN || '123456';
const OUT = process.env.SHOT_DIR || path.join(process.env.HOME || '', '.hermes/profiles/chief-of-staff/cache/scratch');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });

async function unlock(ctx) {
  await ctx.addInitScript(() => {
    try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
    try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
  });
  const p = await ctx.newPage();
  await p.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForTimeout(1500);
  for (let r = 0; r < 2; r++) for (const d of PIN) {
    await p.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
    await p.waitForTimeout(200);
  }
  await p.waitForTimeout(700);
}

// byte-level PNG comparison (no image lib needed: compare raw buffers + a cheap pixel heuristic)
function pngDiff(aPath, bPath) {
  const a = fs.readFileSync(aPath), b = fs.readFileSync(bPath);
  if (a.length !== b.length) return { identical: false, bytesA: a.length, bytesB: b.length, reason: 'size-differ' };
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return { identical: diff === 0, bytesA: a.length, diffBytes: diff };
}

async function run(width, tag) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: width < 500, isMobile: width < 500 });
  await unlock(ctx);
  const page = await ctx.newPage();
  await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2800);

  const info = await page.evaluate(() => {
    const out = [];
    for (const g of document.querySelectorAll('g.recharts-reference-line')) {
      const t = g.querySelector('text');
      if (!t) continue;
      const svg = g.closest('svg');
      const sr = svg.getBoundingClientRect();
      const tr = t.getBoundingClientRect();
      let bb = null; try { const b = t.getBBox(); bb = { x: b.x, w: b.width }; } catch {}
      out.push({
        text: (t.textContent || '').trim(),
        glyphUserX: bb ? bb.x : null,
        glyphUserW: bb ? bb.w : null,
        viewBox: svg.getAttribute('viewBox'),
        svgOverflow: getComputedStyle(svg).overflow,
        svgScreen: { l: Math.round(sr.left), r: Math.round(sr.right), w: Math.round(sr.width) },
        labelScreen: { l: Math.round(tr.left), r: Math.round(tr.right), w: Math.round(tr.width) },
        fullyOutsideViewport: bb ? (bb.x >= svg.viewBox.baseVal.width) : null
      });
    }
    return out;
  });

  // pick the "Current" label's svg
  const sel = await page.evaluate(() => {
    const t = [...document.querySelectorAll('g.recharts-reference-line text')].find(x => (x.textContent || '').trim() === 'Current');
    const svg = t ? t.closest('svg') : null;
    if (!svg) return null;
    svg.setAttribute('data-diag-target', '1');
    return 'svg[data-diag-target]';
  });
  if (!sel) { console.log(`[${tag}] no Current label found`); await ctx.close(); return; }

  await page.locator(sel).scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);

  const withPath = path.join(OUT, `refline-${tag}-with.png`);
  const withoutPath = path.join(OUT, `refline-${tag}-without.png`);
  const ctrlPath = path.join(OUT, `refline-${tag}-ctrl.png`);

  await page.locator(sel).screenshot({ path: withPath });
  await page.evaluate(() => {
    for (const t of document.querySelectorAll('g.recharts-reference-line text')) t.style.visibility = 'hidden';
  });
  await page.waitForTimeout(300);
  await page.locator(sel).screenshot({ path: withoutPath });
  await page.evaluate(() => {
    for (const t of document.querySelectorAll('g.recharts-reference-line text')) t.style.visibility = '';
    const svg = document.querySelector('svg[data-diag-target]');
    if (svg) {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', '5'); t.setAttribute('y', '20'); t.setAttribute('font-size', '14');
      t.setAttribute('fill', '#ff0000'); t.textContent = 'CTRL'; t.setAttribute('data-diag-ctrl', '1');
      svg.appendChild(t);
    }
  });
  await page.waitForTimeout(300);
  await page.locator(sel).screenshot({ path: ctrlPath });

  const labelDiff = pngDiff(withPath, withoutPath);
  const ctrlDiff = pngDiff(withPath, ctrlPath);

  console.log(`\n=== ${tag} (viewport ${width}px) ===`);
  for (const i of info) console.log('  ' + JSON.stringify(i));
  console.log('  LABEL hidden-vs-visible : ' + JSON.stringify(labelDiff));
  console.log('  CONTROL ctrl-vs-visible : ' + JSON.stringify(ctrlDiff));
  console.log('  VERDICT: label visible to user = ' + (labelDiff.identical ? 'NO (fully clipped)' : 'YES'));
  console.log('  VERDICT: control detectable = ' + (ctrlDiff.identical ? 'NO (probe broken)' : 'YES'));
  console.log('  shots: ' + withPath + ' | ' + withoutPath + ' | ' + ctrlPath);

  await ctx.close();
  return { labelDiff, ctrlDiff, info };
}

const mob = await run(390, 'mobile390');
const desk = await run(1280, 'desktop1280');

console.log('\n=== SUMMARY ===');
console.log('mobile390 labelVisible = ' + !mob.labelDiff.identical + '  controlDetectable = ' + !mob.ctrlDiff.identical);
console.log('desktop1280 labelVisible = ' + !desk.labelDiff.identical + '  controlDetectable = ' + !desk.ctrlDiff.identical);
const mobileOnly = mob.labelDiff.identical && !desk.labelDiff.identical;
console.log('MOBILE_ONLY_CLIPPED_LABEL = ' + mobileOnly);
console.log(mobileOnly ? 'REAL_DEFECT_CONFIRMED' : 'NOT_CONFIRMED_AS_MOBILE_DEFECT');
await browser.close();
