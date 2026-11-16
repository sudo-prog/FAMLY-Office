// diag/portal-select-probe.mjs — decisive runtime probe for the Radix-portal tap-target class.
// The canonical gates open the drawer + AI panel; diag/portal-tap.mjs uses in-page el.click(),
// which does NOT dispatch pointerdown, so Radix Select/Dropdown triggers never open.
// This probe uses REAL Playwright locator clicks (pointer events) and MEASURES the opened
// role=option / role=menuitem / role=tab boxes, printing the measured count so a 0-item PASS
// is provably vacuous rather than silent.
//
// Run: TARGET_URL=<live> node diag/portal-select-probe.mjs
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const CASES = [
  { route: '/admin/audit-log', expect: 'role=option', minItems: 1 }, // 1 Select, 4 items
  { route: '/entities/1/tax',  expect: 'role=tab',    minItems: 1 }, // 3 TabsTriggers
  { route: '/assets/prices',   expect: 'custom-tab',  minItems: 1 }, // hand-rolled tabs
];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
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

const measure = (page) => page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('[role=option],[role=menuitem],[role=tab],.tab,[cmdk-item]')) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    out.push({ role: el.getAttribute('role') || el.className.split(' ')[0], tag: el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height), txt: (el.textContent || '').trim().slice(0, 18) });
  }
  return out;
});

let overallFail = 0;
for (const { route, expect, minItems } of CASES) {
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'diag/state.json' });
  const page = await c.newPage();
  try { await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 25000 }); } catch {}
  await page.waitForTimeout(2000);

  // 1. baseline (unopened) measurement
  const base = await measure(page);

  // 2. real pointer click on every Select trigger / combobox, menus FIRST, dialogs LAST.
  const trig = page.locator('button[role=combobox],[aria-haspopup=listbox],[aria-haspopup=menu],[data-state=closed][role=tab]');
  let n = await trig.count();
  for (let i = 0; i < Math.min(n, 3); i++) {
    try { await trig.nth(i).click({ timeout: 2500 }); } catch {}
    await page.waitForTimeout(500);
  }
  const opened = await measure(page);
  const all = [...base, ...opened];
  const small = all.filter(t => t.w < 40 || t.h < 40);
  const classified = all.filter(t => t.role === 'option' || t.role === 'menuitem' || t.role === 'tab');
  console.log(`ROUTE ${route}  triggers=${n}  measured=${all.length}  classified=${classified.length}  small=${small.length}`);
  classified.slice(0, 6).forEach(t => console.log(`   ${t.role} ${t.tag} ${t.w}x${t.h} "${t.txt}"`));
  small.forEach(t => console.log(`   SMALL ${t.role} ${t.tag} ${t.w}x${t.h} "${t.txt}"`));
  if (classified.length < minItems) { console.log(`   !! VACUOUS: expected >=${minItems} classified items, got ${classified.length}`); overallFail++; }
  if (small.length) overallFail++;
  await c.close();
}
await browser.close();
console.log(overallFail ? 'SELECT_PROBE_FAIL' : 'SELECT_PROBE_PASS');
