// diag/probe-vault-chips.mjs — measures the /vault type-filter chip row on the LIVE build.
//
// CONTEXT: an interrupted 2026-11-25 sweep left an uncommitted edit on src/pages/vault.tsx
// that swaps `flex-shrink-0` for `min-w-0` on the chip-row wrapper. Before accepting that edit
// as a real fix (vs. churn), measure the DEPLOYED row: does it overflow / clip / produce
// sub-40px chips at 390x844? If the deployed row is clean, the edit is cosmetic churn.
//
// Measures, per chip-row wrapper found on the page:
//   - the wrapper's own box (left/right/width) vs the 390px viewport
//   - each chip button's box (width/height) and computed min-height
//   - whether the row is clipped by a hidden/clip ancestor
//   - hit-test at each chip centre (what a finger actually lands on)
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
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
  await page.evaluate((x) => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await page.waitForTimeout(170);
}
await page.waitForTimeout(700);
await page.goto(BASE + '/vault', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2500);

const out = await page.evaluate((vw) => {
  const res = { viewport: vw, rows: [], searchRow: null, note: '' };
  // The chip row is the flex container that directly holds the "All" + type filter buttons.
  const allBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === 'All' && b.getBoundingClientRect().width > 0);
  if (!allBtn) { res.note = 'NO_ALL_BUTTON — chip row not found'; return res; }
  const row = allBtn.parentElement;
  const rr = row.getBoundingClientRect();
  const cs = getComputedStyle(row);
  // find the clipper
  let clipper = null, b = row.parentElement;
  while (b) {
    const bc = getComputedStyle(b);
    if (bc.overflowX === 'hidden' || bc.overflowX === 'clip' || bc.overflow === 'hidden') {
      const br = b.getBoundingClientRect();
      clipper = { tag: b.tagName.toLowerCase(), cls: (b.className || '').toString().slice(0, 50), l: Math.round(br.left), r: Math.round(br.right), w: Math.round(br.width) };
      break;
    }
    b = b.parentElement;
  }
  const chips = [...row.querySelectorAll('button')].map(el => {
    const r = el.getBoundingClientRect();
    const c = getComputedStyle(el);
    // hit-test the centre: what does a finger actually land on?
    const cx = Math.max(0, Math.min(vw - 1, Math.round(r.left + r.width / 2)));
    const cy = Math.max(0, Math.round(r.top + r.height / 2));
    const hit = document.elementFromPoint(cx, cy);
    const hitOk = !!(hit && (hit === el || el.contains(hit) || hit.contains(el)));
    return {
      txt: (el.textContent || '').trim().slice(0, 12),
      l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height),
      minH: c.minHeight, flexShrink: c.flexShrink, hitOk,
      hitTag: hit ? hit.tagName.toLowerCase() : null,
    };
  });
  res.rows.push({ cls: (row.className || '').toString().slice(0, 90), l: Math.round(rr.left), r: Math.round(rr.right), w: Math.round(rr.width), scrollW: row.scrollWidth, clientW: row.clientWidth, flexWrap: cs.flexWrap, flexShrink: cs.flexShrink, minW: cs.minWidth, clipper, chips });
  // the search+chips parent row
  const searchRow = row.parentElement;
  if (searchRow) {
    const sr = searchRow.getBoundingClientRect();
    const scs = getComputedStyle(searchRow);
    res.searchRow = { cls: (searchRow.className || '').toString().slice(0, 90), l: Math.round(sr.left), r: Math.round(sr.right), w: Math.round(sr.width), scrollW: searchRow.scrollWidth, clientW: searchRow.clientWidth, flexWrap: scs.flexWrap };
  }
  res.docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  return res;
}, VW);

console.log(JSON.stringify(out, null, 2));
await browser.close();
