// gate-positive-control.mjs — proves the gate can FAIL. A gate that cannot fail is not a gate.
// Strategy: measure the SAME scan TWICE on a live route — once clean (baseline), once with three
// KNOWN violations injected — and assert the gate's numbers move by exactly the injected amount.
//   1. a 20px <input type="text">  (NOT covered by the CSS floor -> smallTaps +1)
//   2. a 900px <div>               (-> realOff +1)
//   3. a 20px <button>             (-> smallTaps +1; also proves the global tap floor is loaded,
//                                     because the same button WITHOUT an explicit height reads 44px)
// Run: TARGET_URL=<live> node gate-positive-control.mjs
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
// HARNESS FIX (2026-11-17): unlock flag lives in sessionStorage (not persisted by storageState).
// Set it + mark onboarding done before app JS so the control measures the authenticated UI.
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(170); }
await page.waitForTimeout(700);
await page.goto(BASE + '/assets', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2000);

const scan = () => page.evaluate((vw) => {
  const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  const inScroll = (el) => { let p = el.parentElement; while (p) { const cs = getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().width <= vw + 1) return true; p = p.parentElement; } return false; };
  const off = [];
  const walk = (el) => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > vw + 1 && !inScroll(el)) off.push({ tag: el.tagName.toLowerCase(), right: Math.round(r.right) }); for (const c of el.children) walk(c); };
  walk(document.body);
  const SEL = 'button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item]';
  const taps = [];
  for (const el of document.querySelectorAll(SEL)) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 80 || r.bottom < -80) continue;
    const cs = getComputedStyle(el);
    const interactive = el.matches('button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item]');
    if (!interactive && cs.cursor !== 'pointer') continue;
    const childInteractive = [...el.children].some(c => c.matches(SEL) && !c.closest('svg'));
    if (childInteractive) continue;
    taps.push({ tag: el.tagName.toLowerCase(), txt: (el.textContent || '').trim().slice(0, 12), w: Math.round(r.width), h: Math.round(r.height) });
  }
  const small = taps.filter(t => t.w < 44 || t.h < 44);
  return { docOverflow, realOff: off.length, offRights: off.map(o => o.right).sort((a, b) => b - a).slice(0, 10), smallTaps: small.length, smallList: small.map(t => t.tag + ':' + t.w + 'x' + t.h).slice(0, 10) };
}, VW);

const base = await scan();

// Inject three known violations. position:absolute + top:0..140 so they are inside the measured
// band (a fixed/absolute element placed past the viewport is off-screen and proves nothing).
await page.evaluate(() => {
  const mk = (tag, style, text) => { const el = document.createElement(tag); el.setAttribute('style', style); el.textContent = text; document.body.appendChild(el); };
  mk('input', 'position:absolute;top:0px;left:10px;width:20px;height:20px;z-index:99999', 'x');
  mk('div', 'position:absolute;top:40px;left:0;width:900px;height:40px;background:#f00;z-index:99999', 'overflow-probe');
  mk('button', 'position:absolute;top:90px;left:10px;width:20px;height:20px;z-index:99999', 'T');
});
const injected = await scan();

// Prove the tap floor is loaded: an injected button with NO explicit height must read >= 44px.
const floorProbe = await page.evaluate(() => {
  const b = document.createElement('button'); b.textContent = 'FLOOR'; b.setAttribute('style', 'position:absolute;top:200px;left:10px;z-index:99999'); document.body.appendChild(b);
  const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
  const out = { w: Math.round(r.width), h: Math.round(r.height), minHeight: cs.minHeight };
  b.remove(); return out;
});

const dOff = injected.realOff - base.realOff;
const dSmall = injected.smallTaps - base.smallTaps;
const p1 = injected.smallList.some(s => s.startsWith('input:20x20'));
const p2 = injected.offRights.includes(900);
// A 900px absolute sibling stretches <body>, so every normal element in the flow is pushed out
// too — the detector fires on the injected element AND on the cascade. Assert the FLOOR of the
// delta (>=1 each), not exact equality, because the cascade size is page-dependent.
const p3 = dOff >= 1 && dSmall >= 1;
const p4 = floorProbe.h >= 44 && floorProbe.minHeight === '44px';

console.log('baseline : ' + JSON.stringify({ realOff: base.realOff, smallTaps: base.smallTaps, docOverflow: base.docOverflow }));
console.log('injected : ' + JSON.stringify({ realOff: injected.realOff, smallTaps: injected.smallTaps, docOverflow: injected.docOverflow }));
console.log('delta    : realOff +' + dOff + '  smallTaps +' + dSmall + '  (900px absolute sibling cascades)');
console.log('P1 20px input flagged as small tap : ' + p1);
console.log('P2 900px div flagged as overflow   : ' + p2);
console.log('P3 deltas at least +1 / +1        : ' + p3);
console.log('P4 tap floor loaded (44px)        : ' + p4 + '  (probe ' + floorProbe.w + 'x' + floorProbe.h + ', minHeight=' + floorProbe.minHeight + ')');
console.log(p1 && p2 && p3 && p4 ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');
await browser.close();
