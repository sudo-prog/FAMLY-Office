// diag/portal-select-probe.mjs — decisive runtime probe for the Radix-portal tap-target class.
// The canonical gates open the drawer + AI panel; diag/portal-tap.mjs uses in-page el.click(),
// which does NOT dispatch pointerdown, so Radix Select/Dropdown triggers never open.
// This probe uses REAL Playwright locator clicks (pointer events) and MEASURES the opened
// role=option / role=menuitem / role=tab boxes, printing the measured count so a 0-item PASS
// is provably vacuous rather than silent.
//
// HARNESS FIX (2026-11-24): the per-route contexts were created from `storageState`, which does NOT
// persist sessionStorage. App.tsx keeps the unlock flag in sessionStorage ('fo-unlocked'), so every
// per-route context rendered the PIN-lock overlay (z-50) ON TOP of the route: the Select trigger was
// unclickable (the overlay swallowed the pointer), 0 role=option items were measured, and the probe
// reported a VACUOUS failure that looked like a defect. The canonical gates received the same fix
// on 2026-11-17; this probe did not, so it was silently measuring the lock screen. Every context now
// sets the unlock flag + onboarding-done BEFORE app JS runs.
//
// HARNESS FIX (2026-11-24): the /assets/prices case expected 'custom-tab' items, but that route's
// hand-rolled tabs are plain inline <button>s (no role=tab, no .tab class) -> the classifier found 0
// and the case was permanently VACUOUS. The case now measures those tab buttons by text, and clicks
// one with a REAL pointer event to prove the panel actually switches.
//
// Run: TARGET_URL=<live> node diag/portal-select-probe.mjs
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const CASES = [
  { route: '/admin/audit-log', expect: 'role=option', minItems: 1 },                                  // 1 Select, 4 items
  { route: '/entities/1/tax',  expect: 'role=tab',    minItems: 1 },                                  // 3 TabsTriggers
  { route: '/assets/prices',   expect: 'custom-tab', minItems: 2, customSel: 'button', textRe: 'equities|crypto', clickText: 'Crypto' },
];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
// Unlock BEFORE app JS — storageState alone does not carry sessionStorage.
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const up = await ctx.newPage();
await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await up.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) {
  await up.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await up.waitForTimeout(170);
}
await up.waitForTimeout(700);
await ctx.storageState({ path: 'diag/state.json' });
await up.close();

const measure = (page, opts = {}) => page.evaluate((o) => {
  const base = '[role=option],[role=menuitem],[role=tab],.tab,[cmdk-item]';
  const sel = o.customSel ? `${base},${o.customSel}` : base;
  const textRe = o.textRe ? new RegExp(o.textRe, 'i') : null;
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const txt = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 18);
    if (textRe && !textRe.test(txt)) continue;
    const via = o.customSel && el.matches(o.customSel) ? 'custom' : 'role';
    out.push({ role: el.getAttribute('role') || el.className.split(' ')[0] || el.tagName.toLowerCase(), tag: el.tagName.toLowerCase(), via, w: Math.round(r.width), h: Math.round(r.height), txt });
  }
  return out;
}, opts);

let overallFail = 0;
for (const cse of CASES) {
  const { route, expect, minItems } = cse;
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'diag/state.json' });
  // Unlock BEFORE app JS in EVERY per-route context (sessionStorage is not in storageState).
  await c.addInitScript(() => {
    try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
    try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
  });
  const page = await c.newPage();
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch {}
  await page.waitForTimeout(2000);

  // 0. hand-rolled tab routes: click the tab with a REAL pointer event first.
  if (cse.clickText) {
    try {
      const tab = page.getByRole('button', { name: new RegExp(cse.clickText, 'i') }).first();
      await tab.scrollIntoViewIfNeeded().catch(() => {});
      await tab.click({ timeout: 3000 });
      await page.waitForTimeout(600);
    } catch {}
  }

  // 1. baseline (unopened) measurement
  const base = await measure(page, cse);

  // 2. real pointer click on every Select trigger / combobox, menus FIRST, dialogs LAST.
  const trig = page.locator('button[role=combobox],[aria-haspopup=listbox],[aria-haspopup=menu],[data-state=closed][role=tab]');
  let n = await trig.count();
  for (let i = 0; i < Math.min(n, 3); i++) {
    try { await trig.nth(i).click({ timeout: 2500 }); } catch {}
    await page.waitForTimeout(500);
  }
  const opened = await measure(page, cse);
  const all = [...base, ...opened];
  const small = all.filter(t => t.w < 40 || t.h < 40);
  const classified = all.filter(t => t.via === 'custom' || t.role === 'option' || t.role === 'menuitem' || t.role === 'tab');
  console.log(`ROUTE ${route}  triggers=${n}  measured=${all.length}  classified=${classified.length}  small=${small.length}`);
  classified.slice(0, 6).forEach(t => console.log(`   ${t.role} ${t.tag} ${t.w}x${t.h} "${t.txt}"`));
  small.forEach(t => console.log(`   SMALL ${t.role} ${t.tag} ${t.w}x${t.h} "${t.txt}"`));
  if (classified.length < minItems) { console.log(`   !! VACUOUS: expected >=${minItems} classified items, got ${classified.length}`); overallFail++; }
  if (small.length) overallFail++;
  await c.close();
}
await browser.close();
console.log(overallFail ? 'SELECT_PROBE_FAIL' : 'SELECT_PROBE_PASS');
