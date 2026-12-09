// diag/diag-surface-overflow.mjs — triage the two anomalies probe-surfaces.mjs flagged on
// 2026-11-30, so a real defect is never mistaken for a harness artifact (and vice versa).
//
//   A) /admin/audit-log  popup  -> an EMPTY-CLASS div spanning left 17 -> right 741 (724px!)
//      Hypothesis 1: the Radix Select popper content wrapper is genuinely wider than the
//                     390px viewport => REAL overflow defect (dropdown runs off-screen).
//      Hypothesis 2: the element is a zero-height measurement artefact of the popper
//                     wrapper (e.g. a `min-width:max-content` wrapper around a 120px
//                     listbox) => harness artifact.
//   B) /projections/cash-flow dialog -> an SVG <g> spanning left 98 -> right 393.
//      Hypothesis 1: a Recharts series genuinely overflows by 3px => minor real defect.
//      Hypothesis 2: SVG internals are outside the app's layout model; the canonical gate
//                     deliberately skips `el.closest('svg')` (Recharts <rect>/<path> false
//                     positives) => probe-surfaces.mjs lacks that guard => harness artifact.
//
// OUTPUT for each flagged element: tag, id, class, computed styles, the FULL ancestor chain
// with their boxes, whether it creates document overflow, and whether it is visually painted.
// Run: TARGET_URL=<live> node diag/diag-surface-overflow.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';

function resolveLaunch() {
  const d = chromium.executablePath();
  if (fs.existsSync(d)) return { executablePath: d };
  const cache = (process.env.HOME || '') + '/.cache/ms-playwright';
  let fb = null;
  try {
    for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = cache + '/' + dir + '/' + rel;
        if (fs.existsSync(p)) { fb = p; break; }
      }
      if (fb) break;
    }
  } catch {}
  return { executablePath: fb || chromium.executablePath() };
}

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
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
  await page.waitForTimeout(180);
}
await page.waitForTimeout(800);

const DUMP = (label) => page.evaluate(({ vw, label }) => {
  const doc = document.documentElement;
  const rows = [];
  for (const el of document.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (!(r.right > vw + 1 || r.left < -1)) continue;
    let a = el.parentElement, scrollA = false;
    while (a) { const ac = getComputedStyle(a); if (ac.overflowX === 'auto' || ac.overflowX === 'scroll') { scrollA = true; break; } a = a.parentElement; }
    if (scrollA) continue;
    const chain = [];
    let p = el;
    while (p && chain.length < 8) {
      const pr = p.getBoundingClientRect();
      const pcs = getComputedStyle(p);
      const cls = (typeof p.className === 'string' ? p.className : (p.className && p.className.baseVal) || '');
      chain.push({
        tag: p.tagName.toLowerCase(),
        id: p.id || '',
        cls: cls.slice(0, 55),
        l: Math.round(pr.left), r: Math.round(pr.right), w: Math.round(pr.width), h: Math.round(pr.height),
        pos: pcs.position, ovx: pcs.overflowX, minW: pcs.minWidth, cssW: pcs.width,
        transform: pcs.transform.slice(0, 30),
        dataState: p.getAttribute ? p.getAttribute('data-state') : null,
        radix: p.getAttribute && p.getAttribute('data-radix-popper-content-wrapper') !== null ? 'popper-wrapper' : ''
      });
      p = p.parentElement;
    }
    const elCls = (typeof el.className === 'string' ? el.className : (el.className && el.className.baseVal) || '');
    rows.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      cls: elCls.slice(0, 60),
      l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height),
      pos: cs.position, ovx: cs.overflowX, inSvg: !!el.closest('svg'),
      chain
    });
  }
  return { label, docOverflow: doc.scrollWidth - doc.clientWidth, bodyScrollW: document.body.scrollWidth, count: rows.length, rows: rows.slice(0, 14) };
}, { vw: VW, label });

const report = (d) => {
  console.log(`\n### ${d.label}  docOverflow=${d.docOverflow} bodyScrollW=${d.bodyScrollW} offending=${d.count}`);
  for (const row of d.rows) {
    console.log(`  - <${row.tag}${row.id ? ' id=' + row.id : ''}> cls="${row.cls}" box=${row.l}->${row.r} (w=${row.w} h=${row.h}) pos=${row.pos} ovx=${row.ovx} inSvg=${row.inSvg}`);
    for (const c of row.chain) {
      console.log(`      ^ ${c.tag}${c.id ? '#' + c.id : ''} [${c.cls}] ${c.l}->${c.r} w=${c.w} h=${c.h} pos=${c.pos} ovx=${c.ovx} minW=${c.minW} cssW=${c.cssW} ${c.radix || ''} ${c.dataState ? 'data-state=' + c.dataState : ''}`);
    }
  }
};

// ---- A) /admin/audit-log : open the Select popup with a REAL pointer click ----
await page.goto(BASE + '/admin/audit-log', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2000);
const trigSel = 'button[role=combobox],[aria-haspopup=listbox],[aria-haspopup=menu],[data-state=closed][role=tab]';
const nTrig = await page.locator(trigSel).count();
let openedA = false;
for (let i = 0; i < Math.min(nTrig, 3); i++) {
  await page.locator(trigSel).nth(i).click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(700);
  openedA = true;
}
console.log('A) audit-log triggers =', nTrig, ' clicked =', openedA);
report(await DUMP('audit-log select open'));

const optInfo = await page.evaluate(() => {
  const opts = [...document.querySelectorAll('[role=option]')];
  const lb = document.querySelector('[role=listbox]');
  const wrap = document.querySelector('[data-radix-popper-content-wrapper]');
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; };
  return {
    optionCount: opts.length,
    optionBoxes: opts.map(o => ({ txt: (o.textContent || '').trim().slice(0, 14), ...box(o) })),
    listbox: box(lb), listboxCls: lb ? String(lb.className).slice(0, 60) : null,
    popperWrapper: box(wrap), popperWrapperCls: wrap ? String(wrap.className).slice(0, 60) : null,
    contentBox: box(document.querySelector('[role=listbox]')?.closest('[data-radix-popper-content-wrapper]') || null),
    contentCls: (() => { const c = document.querySelector('[role=listbox]')?.closest('[data-radix-popper-content-wrapper]'); return c ? String(c.firstElementChild?.className || '').slice(0, 70) : null; })()
  };
});
console.log('  option/listbox detail:', JSON.stringify(optInfo, null, 2));
await page.keyboard.press('Escape').catch(() => {});
await page.waitForTimeout(400);

// ---- B) /projections/cash-flow : open the first dialog and inspect the SVG ----
await page.goto(BASE + '/projections/cash-flow', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2000);
let openedB = false;
const dlgBtn = page.locator('button').filter({ hasText: /export|csv/i }).first();
if (await dlgBtn.count()) {
  await dlgBtn.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(900);
  openedB = true;
}
console.log('\nB) cash-flow dialog opened =', openedB);
report(await DUMP('cash-flow dialog open'));

const svgInfo = await page.evaluate(() => {
  const out = [];
  for (const g of document.querySelectorAll('svg g')) {
    const r = g.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right <= window.innerWidth + 1 && r.left >= -1) continue;
    const svg = g.closest('svg');
    const sr = svg ? svg.getBoundingClientRect() : null;
    out.push({
      gBox: { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) },
      svgBox: sr ? { l: Math.round(sr.left), r: Math.round(sr.right), w: Math.round(sr.width), h: Math.round(sr.height) } : null,
      svgViewBox: svg ? svg.getAttribute('viewBox') : null,
      gChildren: [...g.children].map(c => c.tagName + ':' + (c.getAttribute('class') || '')).slice(0, 4),
      parentCls: g.parentElement ? String(g.parentElement.className).slice(0, 50) : null,
      overflowVisible: svg ? getComputedStyle(svg).overflow : null
    });
  }
  return out.slice(0, 6);
});
console.log('  svg overflow detail:', JSON.stringify(svgInfo, null, 2));

await browser.close();
