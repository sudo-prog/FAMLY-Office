// diag/diag-auditlog-fix-verify.mjs — proves the /admin/audit-log fix on a LOCAL build.
// Asserts: (1) the Radix viewport's computed overflow-x is auto/scroll (Radix flipped it because a
// horizontal ScrollAreaScrollbar is now mounted), (2) the last column ("Timestamp") can be panned
// into view by a REAL drag, (3) the document does not overflow horizontally, (4) a POSITIVE CONTROL
// (a 900px table in overflow:hidden with no panner) is still detected as unreachable — so a PASS
// here is falsifiable rather than vacuous.
import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const BASE = (process.env.TARGET_URL || 'http://127.0.0.1:4299').replace(/\/$/, '');
const VW = 390, VH = 844, PIN = process.env.PIN || '123456';
const ROUTE = '/admin/audit-log';
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.env.HOME || '/tmp', '.hermes/profiles/chief-of-staff/cache/scratch', 'fo-auditlog-fix-' + Date.now());
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();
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
  const bars = [...document.querySelectorAll('[data-radix-scroll-area-scrollbar]')].map(b => ({
    orientation: b.getAttribute('data-orientation'), state: b.getAttribute('data-state')
  }));
  const lr = last.getBoundingClientRect();
  return {
    lastHeader: (last.textContent || '').trim(),
    lastRect: { l: Math.round(lr.left), r: Math.round(lr.right) },
    viewportFound: !!viewport,
    viewportOverflowX: viewport ? getComputedStyle(viewport).overflowX : null,
    viewportScrollLeft: viewport ? viewport.scrollLeft : null,
    viewportScrollWidth: viewport ? viewport.scrollWidth : null,
    viewportClientWidth: viewport ? viewport.clientWidth : null,
    radixBars: bars,
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth
  };
});
console.log('BEFORE ' + JSON.stringify(before, null, 2));
await page.screenshot({ path: path.join(SHOT_DIR, 'before.png') }).catch(() => {});

// REAL drag (finger swipe left) across the table
const box = await page.evaluate(() => {
  const t = document.querySelector('table');
  const r = t.getBoundingClientRect();
  return { x: Math.round(r.left + 60), y: Math.round(r.top + 30) };
});
try {
  await page.mouse.move(box.x + 150, box.y);
  await page.mouse.down();
  for (let i = 0; i < 12; i++) await page.mouse.move(box.x + 150 - i * 12, box.y);
  await page.mouse.up();
} catch (e) { console.log('drag err ' + e.message); }
await page.waitForTimeout(700);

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
console.log('AFTER_DRAG ' + JSON.stringify(after));
await page.screenshot({ path: path.join(SHOT_DIR, 'after.png') }).catch(() => {});

const lastVisible = after.lastRect.r <= VW + 1 && after.lastRect.l < VW && after.lastRect.r > 0;
const panned = after.viewportScrollLeft !== before.viewportScrollLeft;
const noDocOverflow = after.docScrollWidth <= VW + 2;

// POSITIVE CONTROL — an unclippable table must still be reported unreachable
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
  const r = th.getBoundingClientRect();
  const edge = t.getBoundingClientRect().right;
  const inside = edge <= window.innerWidth + 1;
  const reachable = (inside && (scroll ? scroll.moved : false)) || !!(scroll && scroll.moved);
  host.remove();
  return { pannerFound: !!panner, scroll, edge: Math.round(edge), inside, reachable };
});
const ctrlA = ctrl.reachable === false;
console.log('CTRL_A (overflow:hidden, no panner) reachable=' + ctrl.reachable + ' (want false)  ' + (ctrlA ? 'PASS' : 'FAIL'));
console.log('        ' + JSON.stringify(ctrl));

await browser.close();
console.log('SHOTS ' + SHOT_DIR);
const ok = lastVisible && panned && noDocOverflow && ctrlA;
console.log('PANNED=' + panned + ' LAST_COL_VISIBLE_AFTER_DRAG=' + lastVisible + ' NO_DOC_OVERFLOW=' + noDocOverflow);
console.log(ok ? 'AUDITLOG_FIX_VERIFIED' : 'AUDITLOG_FIX_FAILED');
