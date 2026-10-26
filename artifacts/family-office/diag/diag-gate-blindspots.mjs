// diag-gate-blindspots.mjs — proves TWO independent blind spots in gate-tapscan.mjs, using the
// EXACT logic the gate runs (copied verbatim so the result is not a re-implementation):
//   BLIND SPOT A (overflow): `walk()` does `if (pos === 'fixed'||'absolute'||'sticky') { for (const c of el.children) walk(c); return; }`
//     -> an absolutely-positioned WIDE element (right edge past 390) is never pushed to `off`,
//        and its own children are visited instead. `position:absolute` is the standard pattern for
//        wide tables/rows, so this hides the exact defect class probe-clipped-interactive caught.
//   BLIND SPOT B (tap targets): the tap loop skips any element whose children match the selector.
//     -> a wrapped 20px button/div tap target (a real pattern: <div className="..."><button/></div>)
//        reports h===0 to the gate and is structurally invisible, while it is a real sub-44px target.
// Run: TARGET_URL=<live> node diag-gate-blindspots.mjs
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(170); }
await page.waitForTimeout(700);
await page.goto(BASE + '/assets', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2000);

// 1) wide ABSOLUTE element (mirrors a wide absolutely-positioned row/table)
await page.evaluate(() => {
  const el = document.createElement('div');
  el.setAttribute('style', 'position:absolute;top:300px;left:0;width:900px;height:40px;background:#f00;z-index:99999');
  el.textContent = 'WIDE_ABS_PROBE';
  el.setAttribute('data-probe', 'wide');
  document.body.appendChild(el);
});
// 2) small tap target WRAPPED in a larger container (gate skips parents of interactive children)
await page.evaluate(() => {
  const wrap = document.createElement('div');
  wrap.setAttribute('style', 'position:absolute;top:400px;left:10px;z-index:99999');
  wrap.setAttribute('data-probe', 'wrap');
  const btn = document.createElement('button');
  btn.setAttribute('style', 'width:20px;height:20px;display:block');
  btn.textContent = 'T';
  wrap.appendChild(btn);
  document.body.appendChild(wrap);
});

const out = await page.evaluate((vw) => {
  // ---- BEGIN verbatim copy of gate-tapscan.mjs `scan()` ----
  const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  const inScroll = (el) => { let p = el.parentElement; while (p) { const cs = getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().width <= vw + 1) return true; p = p.parentElement; } return false; };
  const off = [];
  const walk = (el) => {
    const cs = getComputedStyle(el);
    const pos = cs.position;
    if (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') { for (const c of el.children) walk(c); return; }
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null && r.right > vw + 1 && !inScroll(el)) { off.push({ tag: el.tagName.toLowerCase(), cls: (el.getAttribute('class') || '').slice(0, 60), right: Math.round(r.right) }); }
    for (const c of el.children) walk(c);
  };
  walk(document.body);
  const SEL = 'button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item],[cmdk-root] *,label[class*="switch"]';
  const taps = [];
  for (const el of document.querySelectorAll(SEL)) {
    if (el.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top > window.innerHeight + 80 || r.bottom < -80) continue;
    const cs = getComputedStyle(el);
    const interactive = el.matches('button,a,[role=button],[role=tab],[role=option],[role=switch],input,select,textarea,[cmdk-item]');
    const cursorPointer = cs.cursor === 'pointer';
    if (!interactive && !cursorPointer) continue;
    const childInteractive = [...el.children].some(c => c.matches(SEL) && !c.closest('svg'));
    if (childInteractive) continue;
    taps.push({ tag: el.tagName.toLowerCase(), cls: (el.getAttribute('class') || '').slice(0, 70), w: Math.round(r.width), h: Math.round(r.height) });
  }
  const small = taps.filter(t => t.w < 44 || t.h < 44);
  // ---- END verbatim copy ----

  const probeWide = document.querySelector('[data-probe=wide]');
  const probeWrap = document.querySelector('[data-probe=wrap]');
  const probeBtn = probeWrap ? probeWrap.querySelector('button') : null;
  const pr = probeWide ? probeWide.getBoundingClientRect() : null;
  const br = probeBtn ? probeBtn.getBoundingClientRect() : null;
  return {
    docOverflow,
    realOff: off.length,
    offHasWideProbe: off.some(o => o.right >= 899),
    totalTaps: taps.length,
    smallTaps: small.length,
    smallHasProbeBtn: small.some(t => t.tag === 'button' && t.w === 20 && t.h === 20),
    probeWideRect: pr ? { l: Math.round(pr.left), r: Math.round(pr.right), w: Math.round(pr.width), h: Math.round(pr.height) } : null,
    probeWideOffsetParent: probeWide ? (probeWide.offsetParent ? probeWide.offsetParent.tagName.toLowerCase() : null) : null,
    probeBtnRect: br ? { w: Math.round(br.width), h: Math.round(br.height) } : null,
    probeBtnHasInteractiveChild: probeBtn ? [...probeBtn.children].some(c => c.matches(SEL)) : null,
    probeWrapIsInteractive: probeWrap ? (getComputedStyle(probeWrap).cursor === 'pointer') : null,
  };
}, VW);

console.log(JSON.stringify(out, null, 1));
console.log('');
console.log('BLIND SPOT A (absolute overflow invisible): ' + (!out.offHasWideProbe && out.probeWideRect && out.probeWideRect.r > 900 ? 'CONFIRMED — wide absolute element (right=' + out.probeWideRect.r + ') NOT in realOff' : 'not reproduced'));
console.log('BLIND SPOT B (wrapped small tap invisible): ' + (!out.smallHasProbeBtn && out.probeBtnRect && out.probeBtnRect.w < 44 ? 'CONFIRMED — wrapped 20px button NOT in smallTaps' : 'not reproduced'));
await browser.close();
