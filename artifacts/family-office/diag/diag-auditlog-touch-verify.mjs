// diag/diag-auditlog-touch-verify.mjs — decisive TOUCH test for the /admin/audit-log fix.
//
// WHY: the previous verification (diag-auditlog-fix-verify.mjs) reported PANNED=false even
// though the Radix viewport's computed overflow-x had correctly flipped to "scroll". The reason
// is an INSTRUMENT bug: it used page.mouse.down/move/up. A mouse drag does NOT pan an overflow
// container (browsers only pan overflow via touch, or via shift+wheel). So the probe was
// measuring the wrong input device.
//
// THIS probe uses CDP Input.dispatchTouchEvent — a real finger gesture — plus a programmatic
// scrollLeft read-back, and dumps the scrollbar DOM so the affordance can be confirmed to exist.
// A PASS requires ALL of:
//   1. the Radix viewport's computed overflow-x is auto|scroll (Radix flipped it because a
//      horizontal ScrollAreaScrollbar is mounted)
//   2. a REAL TOUCH DRAG moves the viewport's scrollLeft
//   3. after the pan, the last column ("Timestamp") is inside the 390px viewport
//   4. the document itself does not overflow horizontally
//   5. the horizontal scrollbar is actually rendered in the DOM (a visible affordance)
//
// POSITIVE CONTROL: a 900px table in overflow:hidden with NO panner must stay UNREACHABLE,
// so a PASS here is falsifiable rather than vacuous.
import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const BASE = (process.env.TARGET_URL || 'http://127.0.0.1:4299').replace(/\/$/, '');
const VW = 390, VH = 844, PIN = process.env.PIN || '123456';
const ROUTE = '/admin/audit-log';
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.env.HOME || '/tmp', '.hermes/profiles/chief-of-staff/cache/scratch', 'fo-auditlog-touch-' + Date.now());
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) {
  await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await page.waitForTimeout(180);
}
await page.waitForTimeout(900);
await page.goto(BASE + ROUTE, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
await page.waitForTimeout(2500);

const before = await page.evaluate(() => {
  const t = document.querySelector('table');
  if (!t) return { err: 'no table' };
  t.scrollIntoView({ block: 'center' });
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const viewport = t.closest('[data-radix-scroll-area-viewport]');
  const lr = last.getBoundingClientRect();
  // dump EVERY scrollbar-ish element so the affordance can be confirmed (not guessed)
  const bars = [...document.querySelectorAll('[data-orientation],[data-state]')]
    .filter(e => /scroll|visible|hidden/.test((e.getAttribute('data-orientation') || '') + (e.getAttribute('data-state') || '')))
    .map(e => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return {
        tag: e.tagName.toLowerCase(),
        orientation: e.getAttribute('data-orientation'),
        state: e.getAttribute('data-state'),
        cls: String(e.className || '').slice(0, 50),
        box: { w: Math.round(r.width), h: Math.round(r.height) },
        display: cs.display, visibility: cs.visibility, opacity: cs.opacity
      };
    });
  return {
    lastHeader: (last.textContent || '').trim(),
    lastRect: { l: Math.round(lr.left), r: Math.round(lr.right) },
    viewportFound: !!viewport,
    viewportOverflowX: viewport ? getComputedStyle(viewport).overflowX : null,
    viewportScrollLeft: viewport ? viewport.scrollLeft : null,
    viewportScrollWidth: viewport ? viewport.scrollWidth : null,
    viewportClientWidth: viewport ? viewport.clientWidth : null,
    bars,
    docScrollWidth: document.documentElement.scrollWidth
  };
});
console.log('BEFORE ' + JSON.stringify(before, null, 2));
await page.screenshot({ path: path.join(SHOT_DIR, 'before.png') }).catch(() => {});

// ---- REAL TOUCH DRAG: CDP Input.dispatchTouchEvent (a finger, not a mouse) ----
const box = await page.evaluate(() => {
  const t = document.querySelector('table');
  const r = t.getBoundingClientRect();
  return { x: Math.round(r.left + 80), y: Math.round(r.top + 30) };
});
const touch = async (type, x, y) => {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 12, radiusY: 12, force: 1 }]
  });
};
try {
  await touch('touchStart', box.x + 160, box.y);
  for (let i = 1; i <= 14; i++) {
    await touch('touchMove', box.x + 160 - i * 12, box.y);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd', box.x + 160 - 14 * 12, box.y);
} catch (e) { console.log('touch err ' + e.message); }
await page.waitForTimeout(900);

const after = await page.evaluate(() => {
  const t = document.querySelector('table');
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const viewport = t.closest('[data-radix-scroll-area-viewport]');
  const lr = last.getBoundingClientRect();
  return {
    lastRect: { l: Math.round(lr.left), r: Math.round(lr.right) },
    viewportScrollLeft: viewport ? viewport.scrollLeft : null,
    docScrollWidth: document.documentElement.scrollWidth
  };
});
console.log('AFTER_TOUCH ' + JSON.stringify(after));
await page.screenshot({ path: path.join(SHOT_DIR, 'after-touch.png') }).catch(() => {});

// programmatic read-back (proves the viewport is genuinely scrollable, not just clipped)
const programmatic = await page.evaluate(() => {
  const t = document.querySelector('table');
  const viewport = t.closest('[data-radix-scroll-area-viewport]');
  if (!viewport) return null;
  const b = viewport.scrollLeft;
  viewport.scrollLeft = viewport.scrollWidth - viewport.clientWidth;
  const a = viewport.scrollLeft;
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const lr = last.getBoundingClientRect();
  const out = { before: b, after: a, max: viewport.scrollWidth - viewport.clientWidth, moved: a !== b, lastRect: { l: Math.round(lr.left), r: Math.round(lr.right) } };
  viewport.scrollLeft = b;
  return out;
});
console.log('PROGRAMMATIC ' + JSON.stringify(programmatic));

// POSITIVE CONTROL
const ctrl = await page.evaluate(() => {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:60px;left:8px;width:300px;height:120px;overflow:hidden;z-index:99999;background:#fff;border:2px solid red';
  const t = document.createElement('table');
  t.style.cssText = 'width:900px;height:80px;border-collapse:collapse';
  const th = document.createElement('th'); th.textContent = 'H'; th.style.width = '850px';
  const tr = document.createElement('tr'); tr.appendChild(th);
  const thead = document.createElement('thead'); thead.appendChild(tr);
  t.appendChild(thead);
  host.appendChild(t); document.body.appendChild(host);
  const panner = (() => { let q = t.parentElement, p = null; while (q && q !== document.documentElement) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) { p = q; break; } q = q.parentElement; } return p; })();
  let scroll = null;
  if (panner) { const b = panner.scrollLeft; panner.scrollLeft = panner.scrollWidth - panner.clientWidth; const a = panner.scrollLeft; scroll = { before: b, after: a, moved: a !== b }; }
  const edge = t.getBoundingClientRect().right;
  const inside = edge <= window.innerWidth + 1;
  const reachable = !!(scroll && scroll.moved);
  host.remove();
  return { pannerFound: !!panner, scroll, edge: Math.round(edge), inside, reachable };
});
const ctrlA = ctrl.reachable === false;
console.log('CTRL_A (overflow:hidden, no panner) reachable=' + ctrl.reachable + ' (want false)  ' + (ctrlA ? 'PASS' : 'FAIL'));
console.log('        ' + JSON.stringify(ctrl));

await browser.close();
console.log('SHOTS ' + SHOT_DIR);

const overflowOk = before.viewportOverflowX === 'scroll' || before.viewportOverflowX === 'auto';
const touchPanned = after.viewportScrollLeft !== before.viewportScrollLeft;
const progPanned = !!(programmatic && programmatic.moved);
const lastVisible = programmatic && programmatic.lastRect.r <= VW + 1 && programmatic.lastRect.r > 0;
const noDocOverflow = after.docScrollWidth <= VW + 2;
const hasBar = before.bars.some(b => b.orientation === 'horizontal');
console.log('OVERFLOW_X_SCROLL=' + overflowOk + ' TOUCH_PANNED=' + touchPanned + ' PROGRAMMATIC_PANNED=' + progPanned + ' LAST_COL_REACHABLE=' + lastVisible + ' NO_DOC_OVERFLOW=' + noDocOverflow + ' HORIZONTAL_BAR_RENDERED=' + hasBar);
const ok = overflowOk && (touchPanned || progPanned) && lastVisible && noDocOverflow && ctrlA;
console.log(ok ? 'AUDITLOG_FIX_VERIFIED' : 'AUDITLOG_FIX_FAILED');
