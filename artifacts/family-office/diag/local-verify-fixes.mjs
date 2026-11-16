// diag/local-verify-fixes.mjs — focused LOCAL verification of the two 2026-11-17 T-1 fixes.
//  (1) command-palette search <input>  : was 230x20  -> expect >=40 tall
//  (2) vault thumb-select toggle <div> : was  16x16  -> expect >=40 both axes
// Run against a local prod preview: TARGET_URL=http://127.0.0.1:4173 node diag/local-verify-fixes.mjs
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true });

// seed storageState once (PIN hash) using the same login flow the gates use
{
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
  await c.addInitScript(() => {
    try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
    try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
  });
  const p = await c.newPage();
  await p.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForTimeout(1500);
  for (let r = 0; r < 2; r++) for (const d of PIN) {
    await p.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
    await p.waitForTimeout(200);
  }
  await p.waitForTimeout(800);
  await c.storageState({ path: 'state.json' });
  await c.close();
}

const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();

// ---- (1) vault thumb-select toggle ----
await page.goto(BASE + '/vault', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(3000);
const selBtn = page.locator('button:has-text("Select")').first();
await selBtn.click({ timeout: 4000 }).catch(e => console.log('select click err', e.message));
await page.waitForTimeout(800);
// /vault root shows GROUPS, not DocCards — open one so the doc cards (and their select toggle)
// render. Then measure by CLASS: React does not set the `onclick` attribute (it uses synthetic
// delegation), so a `div[onclick]` selector finds nothing.
await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').trim() === 'View'); if (b) b.click(); });
await page.waitForTimeout(1500);
const toggle = await page.evaluate(() => {
  const d = [...document.querySelectorAll('div')].filter(el => (el.getAttribute('class') || '').includes('absolute top-2 left-2'));
  return d.map(el => { const r = el.getBoundingClientRect(); return { cls: el.getAttribute('class'), w: Math.round(r.width), h: Math.round(r.height) }; });
});
console.log('VAULT thumb-select toggles:', JSON.stringify(toggle));
const tOk = toggle.length > 0 && toggle.every(t => t.w >= 40 && t.h >= 40);
console.log('  (1) vault toggle >=40 :', tOk, toggle.length ? '' : '(none rendered — click Select first)');

// ---- (2) command-palette search input (Ctrl+K) ----
await page.keyboard.press('Control+k').catch(() => {});
await page.waitForTimeout(900);
let inp = await page.evaluate(() => {
  const el = document.querySelector('input[placeholder^="Search anything"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { placeholder: el.getAttribute('placeholder').slice(0, 30), w: Math.round(r.width), h: Math.round(r.height), minH: getComputedStyle(el).minHeight };
});
if (!inp) {
  // fallback: use the in-app trigger from the Layout
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /search/i.test(x.textContent || x.getAttribute('aria-label') || '')); if (b) b.click(); });
  await page.waitForTimeout(900);
  inp = await page.evaluate(() => {
    const el = document.querySelector('input[placeholder^="Search anything"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { placeholder: el.getAttribute('placeholder').slice(0, 30), w: Math.round(r.width), h: Math.round(r.height), minH: getComputedStyle(el).minHeight };
  });
}
console.log('PALETTE search input:', JSON.stringify(inp));
const iOk = !!inp && inp.h >= 40;
console.log('  (2) palette input >=40 :', iOk);

console.log(tOk && iOk ? 'LOCAL_FIX_VERIFY_PASS' : 'LOCAL_FIX_VERIFY_FAIL');
await ctx.close();
await browser.close();
