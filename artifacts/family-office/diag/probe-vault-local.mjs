// diag/probe-vault-local.mjs — LOCAL verification of the /vault chip-row fix at 320px.
//
// Runs against the LOCAL preview (the freshly built bundle) so the FIX can be measured before
// it is pushed. It measures the chip-row wrapper's box and each chip's reachability at 320px
// and at 390px, and reports whether any chip is clipped by a hidden/clip ancestor.
//
// Run: TARGET_URL=http://127.0.0.1:4199 node diag/probe-vault-local.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'http://127.0.0.1:4199').replace(/\/$/, '');
const PIN = process.env.PIN || '123456';

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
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

const measure = async (vw, vh) => {
  await page.setViewportSize({ width: vw, height: vh });
  await page.goto(BASE + '/vault', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  return await page.evaluate((vw) => {
    const allBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === 'All' && b.getBoundingClientRect().width > 0);
    if (!allBtn) return { note: 'no All button (route did not render)' };
    const row = allBtn.parentElement;
    const rr = row.getBoundingClientRect();
    const cs = getComputedStyle(row);
    const clipped = [];
    for (const el of row.querySelectorAll('button')) {
      const r = el.getBoundingClientRect();
      const past = r.right > vw + 1;
      // a chip is CLIPPED if it extends past the viewport AND a hidden/clip ancestor cuts it
      let clipper = null, p = row.parentElement;
      while (p && p !== document.body && p !== document.documentElement) {
        const pc = getComputedStyle(p);
        if (pc.overflowX === 'hidden' || pc.overflowX === 'clip' || pc.overflow === 'hidden' || pc.overflow === 'clip') { clipper = { tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 50) }; break; }
        p = p.parentElement;
      }
      if (past) clipped.push({ txt: (el.textContent || '').trim().slice(0, 12), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), clippedBy: clipper });
    }
    return {
      viewport: vw,
      rowCls: (row.className || '').toString(),
      rowL: Math.round(rr.left), rowR: Math.round(rr.right), rowW: Math.round(rr.width),
      scrollW: row.scrollWidth, clientW: row.clientWidth,
      flexShrink: cs.flexShrink, minW: cs.minWidth, flexWrap: cs.flexWrap,
      chips: [...row.querySelectorAll('button')].map(el => { const r = el.getBoundingClientRect(); return { txt: (el.textContent || '').trim().slice(0, 12), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; }),
      clippedChips: clipped,
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, vw);
};

const at320 = await measure(320, 568);
const at390 = await measure(390, 844);
console.log('=== LOCAL BUILD @320x568 ===');
console.log(JSON.stringify(at320, null, 2));
console.log('\n=== LOCAL BUILD @390x844 ===');
console.log(JSON.stringify(at390, null, 2));

const bad320 = at320.clippedChips.length;
const bad390 = at390.clippedChips.length;
console.log(`\nCLIPPED_CHIPS 320=${bad320} 390=${bad390}`);
console.log(bad320 === 0 && bad390 === 0 ? 'LOCAL_FIX_VERIFIED' : 'LOCAL_FIX_NOT_VERIFIED');
await browser.close();
