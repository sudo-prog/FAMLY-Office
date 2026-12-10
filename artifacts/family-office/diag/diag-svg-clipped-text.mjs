// diag-svg-clipped-text.mjs — repo-wide detector for "SVG TEXT RENDERS NOTHING" (content loss).
//
// THE CLASS (found 2026-12-11 on /projections/cash-flow):
//   A Recharts <ReferenceLine label={{ value:"Current", position:"right" }}> on a horizontal
//   (y=) line is placed with textAnchor=start at the RIGHT END of the plot area. The svg's
//   viewBox is exactly the plot width, the svg computes overflow:hidden, and the glyph run
//   starts at user-space x = viewBox.width => the whole label sits OUTSIDE the visible
//   viewport and is clipped away. PROVEN by pixel test: hiding the label yields a
//   byte-identical PNG, while an injected control text yields a different PNG.
//   The navigate gates CANNOT see this: the tap/overflow walks skip `el.closest('svg')`.
//
// DETECTOR: for every <text> inside an <svg> whose computed overflow is hidden/clip, compute
//   getBBox() in the svg's user space and compare against the svg's viewBox. If the glyph run
//   lies ENTIRELY outside the viewBox on any axis, the text renders NOTHING -> content loss.
//   Partially-outside is reported separately (visually truncated, lower severity).
//
// POSITIVE CONTROL: inject a <text> at x=9999 (far outside the viewBox) and require the
//   detector to flag it -> the "0 found" result is falsifiable, not vacuous.
//
// Run: TARGET_URL=<live> node diag/diag-svg-clipped-text.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';

const ROUTES = [
  '/', '/assets', '/transactions', '/vault', '/entities', '/entities/1',
  '/report', '/projections', '/home-office', '/research', '/tax-report',
  '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications',
  '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks',
  '/research/watchlist', '/assets/prices', '/estate', '/white-label',
  '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'
];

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

const scan = () => page.evaluate(() => {
  const out = [];
  for (const svg of document.querySelectorAll('svg')) {
    const cs = getComputedStyle(svg);
    if (!(cs.overflow === 'hidden' || cs.overflow === 'clip' || cs.overflowX === 'hidden' || cs.overflowX === 'clip')) continue;
    const vb = svg.viewBox && svg.viewBox.baseVal;
    if (!vb || !vb.width || !vb.height) continue;
    for (const t of svg.querySelectorAll('text')) {
      let b;
      try { b = t.getBBox(); } catch { continue; }
      if (!b || b.width === 0 || b.height === 0) continue;
      const txt = (t.textContent || '').trim();
      if (!txt) continue;
      const outsideRight = b.x >= vb.width - 0.5;
      const outsideLeft = b.x + b.width <= 0.5;
      const outsideBottom = b.y >= vb.height - 0.5;
      const outsideTop = b.y + b.height <= 0.5;
      const fully = outsideRight || outsideLeft || outsideBottom || outsideTop;
      const partial = !fully && (b.x + b.width > vb.width + 0.5 || b.x < -0.5 || b.y + b.height > vb.height + 0.5 || b.y < -0.5);
      if (!fully && !partial) continue;
      out.push({
        text: txt.slice(0, 24),
        cls: String(t.getAttribute('class') || '').slice(0, 60),
        parentG: t.closest('g') ? String(t.closest('g').getAttribute('class') || '').slice(0, 60) : '',
        bbox: { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 },
        viewBox: `${vb.width}x${vb.height}`,
        severity: fully ? 'FULLY_CLIPPED' : 'PARTIALLY_CLIPPED'
      });
    }
  }
  return out;
});

let totalFull = 0, totalPartial = 0;
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(2400);
  const rows = await scan();
  const full = rows.filter(r => r.severity === 'FULLY_CLIPPED');
  const part = rows.filter(r => r.severity === 'PARTIALLY_CLIPPED');
  totalFull += full.length; totalPartial += part.length;
  if (rows.length) {
    console.log(`${full.length || part.length ? 'FAIL' : 'OK  '} ${route.padEnd(26)} fullyClipped=${full.length} partiallyClipped=${part.length}`);
    for (const r of rows.slice(0, 5)) console.log('      ' + JSON.stringify(r));
  } else {
    console.log(`OK   ${route.padEnd(26)} fullyClipped=0 partiallyClipped=0`);
  }
}

// ---- POSITIVE CONTROL: inject a text far outside the viewBox -> must be flagged ----
await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2400);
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
console.log(`\nPOSITIVE CONTROL (text at x=9999 flagged) : ${ctrlCaught ? 'PASS' : 'FAIL'}`);
console.log(`ROUTES=${ROUTES.length} FULLY_CLIPPED_TEXT=${totalFull} PARTIALLY_CLIPPED_TEXT=${totalPartial}`);
console.log(ctrlCaught && totalFull > 0 ? 'SVG_CLIPPED_TEXT_DEFECT_CONFIRMED' : (ctrlCaught ? 'SVG_CLIPPED_TEXT_CLEAN' : 'PROBE_BROKEN'));
await browser.close();
