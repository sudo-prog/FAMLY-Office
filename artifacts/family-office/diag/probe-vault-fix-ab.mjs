// diag/probe-vault-fix-ab.mjs — A/B runtime test of the /vault chip-row fix.
//
// The deployed build carries `flex-shrink-0` on the type-filter chip row. At 320px the row's
// intrinsic width (310px) exceeds the available width, and because `flex-shrink-0` forbids
// shrinking, the trailing "insurance" chip is CUT OFF by the page's `overflow-x-hidden`
// scroll container — unreachable by the user. The canonical 390x844 gates cannot see this
// (docOverflow=0 because the container swallows the overflow).
//
// This probe toggles the candidate class on the LIVE page at 320px and measures whether the
// clip disappears. It edits the DOM only (no app code) — it is a hypothesis test, not a fix.
//
// Run: TARGET_URL=<live> node diag/probe-vault-fix-ab.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 320, PIN = process.env.PIN || '123456';

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 568 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) {
  await page.evaluate((x) => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await page.waitForTimeout(170);
}
await page.waitForTimeout(700);
await page.goto(BASE + '/vault', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const measure = () => page.evaluate((vw) => {
  const allBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === 'All' && b.getBoundingClientRect().width > 0);
  if (!allBtn) return { note: 'no All button' };
  const row = allBtn.parentElement;
  const rr = row.getBoundingClientRect();
  const cs = getComputedStyle(row);
  // any chip whose right edge exceeds the viewport AND is clipped by a hidden ancestor
  const clipped = [];
  for (const el of row.querySelectorAll('button')) {
    const r = el.getBoundingClientRect();
    if (r.right <= vw + 1) continue;
    // is it actually unreachable? hit-test the visible part
    const x = Math.min(vw - 1, Math.max(0, Math.round(r.left + r.width / 2)));
    const y = Math.max(0, Math.round(r.top + r.height / 2));
    const hit = document.elementFromPoint(x, y);
    const reachable = !!(hit && (hit === el || el.contains(hit) || hit.contains(el)));
    clipped.push({ txt: (el.textContent || '').trim().slice(0, 12), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), reachable, hitTag: hit ? hit.tagName.toLowerCase() : null });
  }
  return {
    rowCls: (row.className || '').toString(),
    rowL: Math.round(rr.left), rowR: Math.round(rr.right), rowW: Math.round(rr.width),
    scrollW: row.scrollWidth, clientW: row.clientWidth,
    flexShrink: cs.flexShrink, minW: cs.minWidth, flexWrap: cs.flexWrap,
    overflowedChips: clipped,
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}, VW);

const before = await measure();
console.log('=== BEFORE (deployed: flex-shrink-0) ===');
console.log(JSON.stringify(before, null, 2));

// Apply the candidate fix in the DOM only.
await page.evaluate(() => {
  const allBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === 'All' && b.getBoundingClientRect().width > 0);
  if (!allBtn) return;
  const row = allBtn.parentElement;
  row.classList.remove('flex-shrink-0');
  row.classList.add('min-w-0');
});
await page.waitForTimeout(400);

const after = await measure();
console.log('\n=== AFTER (DOM-only candidate: min-w-0, no flex-shrink-0) ===');
console.log(JSON.stringify(after, null, 2));

const bClip = before.overflowedChips.filter(c => !c.reachable).length;
const aClip = after.overflowedChips.filter(c => !c.reachable).length;
console.log(`\nUNREACHABLE_CHIPS before=${bClip} after=${aClip}`);
console.log(bClip > 0 && aClip === 0 ? 'FIX_HYPOTHESIS_CONFIRMED' : 'FIX_HYPOTHESIS_NOT_CONFIRMED');

await browser.close();
