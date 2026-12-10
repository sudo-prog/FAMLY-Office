// diag-verify-refline-local.mjs — verifies the ReferenceLine label fix on a LOCAL PROD BUILD.
//
// WHY LOCAL: the live URL still serves the OLD bundle until Vercel deploys. Re-running the
// detector against the live URL after a local edit proves nothing. This script starts the
// built bundle with a static server on 127.0.0.1:4173 and measures the chart there.
//
// It reuses the SAME detector logic as diag-svg-clipped-text.mjs (glyph bbox vs svg viewBox,
// with a positive control) so the before/after numbers are directly comparable.
//
// Run: node diag/diag-verify-refline-local.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';

const browser = await chromium.launch({ headless: true });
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
await page.waitForTimeout(700);
await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(3000);

const scan = () => page.evaluate(() => {
  const out = [];
  for (const svg of document.querySelectorAll('svg')) {
    const cs = getComputedStyle(svg);
    if (!(cs.overflow === 'hidden' || cs.overflow === 'clip' || cs.overflowX === 'hidden' || cs.overflowX === 'clip')) continue;
    const vb = svg.viewBox && svg.viewBox.baseVal;
    if (!vb || !vb.width || !vb.height) continue;
    for (const t of svg.querySelectorAll('text')) {
      let b; try { b = t.getBBox(); } catch { continue; }
      if (!b || b.width === 0 || b.height === 0) continue;
      const txt = (t.textContent || '').trim();
      if (!txt) continue;
      const fully = b.x >= vb.width - 0.5 || b.x + b.width <= 0.5 || b.y >= vb.height - 0.5 || b.y + b.height <= 0.5;
      const partial = !fully && (b.x + b.width > vb.width + 0.5 || b.x < -0.5 || b.y + b.height > vb.height + 0.5 || b.y < -0.5);
      if (!fully && !partial) continue;
      out.push({ text: txt.slice(0, 24), cls: String(t.getAttribute('class') || '').slice(0, 50), bbox: { x: Math.round(b.x * 10) / 10, w: Math.round(b.width * 10) / 10 }, viewBox: `${vb.width}x${vb.height}`, severity: fully ? 'FULLY_CLIPPED' : 'PARTIALLY_CLIPPED' });
    }
  }
  return out;
});

const before = await scan();

// measure the "Current" label specifically
const label = await page.evaluate(() => {
  const t = [...document.querySelectorAll('g.recharts-reference-line text')].find(x => (x.textContent || '').trim() === 'Current');
  if (!t) return { found: false };
  const svg = t.closest('svg');
  const b = t.getBBox();
  const vb = svg.viewBox.baseVal;
  const fully = b.x >= vb.width - 0.5 || b.x + b.width <= 0.5;
  return { found: true, glyphX: Math.round(b.x * 10) / 10, glyphW: Math.round(b.width * 10) / 10, viewBoxW: vb.width, fullyClipped: fully, visible: !fully };
});
console.log('=== /projections/cash-flow (LOCAL BUILD) ===');
console.log('  Current label: ' + JSON.stringify(label));

// POSITIVE CONTROL: inject an out-of-viewBox text -> must be flagged
await page.evaluate(() => {
  const svg = document.querySelector('svg');
  if (!svg) return;
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', '9999'); t.setAttribute('y', '20'); t.setAttribute('font-size', '12');
  t.textContent = 'CTRL_OUTSIDE';
  svg.appendChild(t);
});
await page.waitForTimeout(300);
const ctrl = await scan();
const ctrlCaught = ctrl.some(r => r.text === 'CTRL_OUTSIDE' && r.severity === 'FULLY_CLIPPED');
await page.evaluate(() => { for (const t of document.querySelectorAll('text')) if ((t.textContent || '').trim() === 'CTRL_OUTSIDE') t.remove(); });

const fully = before.filter(r => r.severity === 'FULLY_CLIPPED');
const partial = before.filter(r => r.severity === 'PARTIALLY_CLIPPED');
console.log('  clipped text rows: ' + JSON.stringify(before));
console.log(`  FULLY_CLIPPED=${fully.length} PARTIALLY_CLIPPED=${partial.length}`);
console.log(`  POSITIVE CONTROL (x=9999 flagged) : ${ctrlCaught ? 'PASS' : 'FAIL'}`);
console.log(ctrlCaught && fully.length === 0 && label.found && label.visible ? 'LOCAL_FIX_VERIFIED' : 'LOCAL_FIX_NOT_VERIFIED');
await browser.close();
