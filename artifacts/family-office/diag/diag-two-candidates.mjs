// diag/diag-two-candidates.mjs — FACTS-ONLY diagnostic for the two remaining reachability
// candidates. No verdict logic: it dumps the ancestor chain, the scroll geometry, and a
// before/after measurement so a human can decide which (if any) is a real defect.
//
//   /admin/audit-log   — the Radix ScrollArea viewport is overflow-x:hidden and the inner
//                        `overflow-x-auto` wrapper is sized to the CONTENT (cw==sw==740), so it
//                        has nothing to scroll. Hypothesis: the Timestamp column is clipped.
//   /report/export-pdf — the wrapper DOES scroll (max=364) yet the last column measured at
//                        x=-55..-8, which contradicts the arithmetic (expected right edge ~333).
//                        Hypothesis: a DIFFERENT ancestor is the real scroller.
//
// Run: TARGET_URL=<live> node diag/diag-two-candidates.mjs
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
  await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
  await page.waitForTimeout(180);
}
await page.waitForTimeout(900);

const dump = (label) => page.evaluate((lbl) => {
  const t = document.querySelector('table');
  if (!t) return { label: lbl, error: 'no table' };
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const chain = [];
  let p = t;
  while (p && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    const r = p.getBoundingClientRect();
    chain.push({
      tag: p.tagName.toLowerCase(),
      cls: String(p.className || '').slice(0, 52),
      disp: cs.display,
      ox: cs.overflowX, oy: cs.overflowY,
      cw: p.clientWidth, sw: p.scrollWidth,
      sl: p.scrollLeft,
      rect: { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
      radixViewport: p.hasAttribute('data-radix-scroll-area-viewport'),
      scrollable: (cs.overflowX === 'auto' || cs.overflowX === 'scroll')
    });
    p = p.parentElement;
  }
  const lr = last ? last.getBoundingClientRect() : null;
  return {
    label: lbl,
    headers: ths.map(th => (th.textContent || '').trim()),
    lastHeader: last ? (last.textContent || '').trim() : null,
    lastRect: lr ? { l: Math.round(lr.left), r: Math.round(lr.right), t: Math.round(lr.top), b: Math.round(lr.bottom) } : null,
    chain
  };
}, label);

for (const route of ['/admin/audit-log', '/report/export-pdf']) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2500);
  const before = await dump(route + ' BEFORE');
  console.log('\n===== ' + route + ' =====');
  console.log('headers: ' + JSON.stringify(before.headers));
  console.log('lastHeader: ' + before.lastHeader + ' rect: ' + JSON.stringify(before.lastRect));
  for (const c of before.chain) {
    console.log(`  ${c.tag.padEnd(6)} ${String(c.cls).padEnd(54)} disp=${String(c.disp).padEnd(6)} ox=${String(c.ox).padEnd(8)} oy=${String(c.oy).padEnd(8)} cw=${String(c.cw).padEnd(5)} sw=${String(c.sw).padEnd(5)} sl=${String(c.sl).padEnd(5)} rect=${JSON.stringify(c.rect)}${c.radixViewport ? ' <RADIX-VIEWPORT>' : ''}${c.scrollable ? ' [SCROLLABLE]' : ''}`);
  }
  // scroll EVERY container in the chain (auto|scroll AND hidden, since hidden boxes are
  // programmatically scrollable) and see which one actually moves the last column
  const after = await page.evaluate(() => {
    const t = document.querySelector('table');
    const ths = [...t.querySelectorAll('thead th')];
    const last = ths[ths.length - 1];
    const chain = [];
    let p = t;
    while (p && p !== document.documentElement) { chain.push(p); p = p.parentElement; }
    const htmlPrev = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = 'auto';
    const moves = [];
    for (const el of chain) {
      const cs = getComputedStyle(el);
      if (!['auto', 'scroll', 'hidden', 'clip'].includes(cs.overflowX)) continue;
      const before = el.scrollLeft;
      const max = el.scrollWidth - el.clientWidth;
      el.style.scrollBehavior = 'auto';
      el.scrollLeft = max;
      const rb = el.scrollLeft;
      if (rb !== before || max > 0) {
        moves.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 52), ox: cs.overflowX, max, before, rb });
      }
    }
    const lr = last.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const hit = (lr.top >= 0 && lr.bottom <= vh) ? (() => { const h = document.elementFromPoint(Math.min(vw - 1, Math.max(0, lr.right - 3)), Math.round(lr.top + lr.height / 2)); return h ? h.tagName.toLowerCase() + '.' + String(h.className || '').slice(0, 34) : null; })() : 'n/a (vertically offscreen)';
    const out = {
      moves,
      lastRect: { l: Math.round(lr.left), r: Math.round(lr.right), t: Math.round(lr.top), b: Math.round(lr.bottom) },
      horizontallyVisible: lr.left < vw - 1 && lr.right > 1,
      fullyVisible: lr.top >= 0 && lr.bottom <= vh && lr.left >= 0 && lr.right <= vw,
      hitAtRightEdge: hit
    };
    for (const el of chain) { el.scrollLeft = 0; el.style.scrollBehavior = ''; }
    document.documentElement.style.scrollBehavior = htmlPrev;
    return out;
  });
  console.log('AFTER scrolling every container chain:');
  console.log('  moves: ' + JSON.stringify(after.moves, null, 0));
  console.log('  lastRect: ' + JSON.stringify(after.lastRect) + ' horizontallyVisible=' + after.horizontallyVisible + ' fullyVisible=' + after.fullyVisible);
  console.log('  hitAtRightEdge: ' + after.hitAtRightEdge);
}

await browser.close();
