// diag/diag-reachability-decisive.mjs — the DECISIVE reachability probe (v5, corrected).
//
// CORRECTIONS over earlier attempts (each found by cross-checking library source / app CSS):
//  1. SCOPING: `document.querySelector('table')` and `document.querySelector('div.overflow-x-auto')`
//     can belong to DIFFERENT tables on a page. Every measurement walks the ACTUAL ancestor
//     chain of the specific table being judged.
//  2. `overflow-x:hidden` is NOT user-scrollable (CSS Overflow 3): no scrollbar, no touch
//     panning. Programmatic `scrollLeft=` still works on it, which is why the earlier
//     "reachability" tests looked fine while the content was actually unreachable.
//  3. A mouse drag does NOT scroll an overflow container (Chromium scrolls only on
//     touch/wheel); the earlier "dragMoved=0" readings were a harness artefact.
//  4. v2 INVERTED LOGIC: after scrolling a table to its RIGHT-most position the LEFT-most
//     columns legitimately leave the viewport — that is normal, not a defect.
//  5. v3 used the NEAREST overflow-x ancestor only. WRONG: the <Table> component wraps every
//     table in `div.relative.w-full.overflow-auto`, which STRETCHES to the table's full
//     width (cw == sw => it cannot pan) while an OUTER `overflow-x-auto` can still pan the
//     whole table. The rule must be: ANY ancestor that can pan makes the table reachable.
//  6. **THE REAL PROBE BUG (v4)**: src/index.css sets `html { scroll-behavior: smooth }`.
//     Assigning `el.scrollLeft = 999999` therefore ANIMATES, and every measurement taken
//     immediately afterwards read the PRE-animation position. That made pannable tables
//     look unreachable ("last header still off-screen"). The fix is to set
//     `scroll-behavior:auto` inline on the element before assigning scrollLeft, and to
//     wait a frame. THIS ALSO AFFECTS REAL USERS: a programmatic scroll is animated, but a
//     finger swipe is not, so reachability must be measured with the animation disabled.
//
// FINAL RULE (per table):
//   pannable = an ancestor exists with overflow-x auto|scroll AND scrollWidth > clientWidth+2
//   - if pannable            => REACHABLE (standard mobile pattern: swipe the table)
//   - else if an ancestor clips overflow it cannot pan (hidden|clip, scrollWidth>clientWidth)
//                             => UNREACHABLE = REAL DEFECT
//   - else                   => REACHABLE (nothing is clipped)
//
// POSITIVE CONTROL: the probe injects a clone of the first table into a container with
// overflow-x:hidden and no pannable ancestor; the probe MUST flag that as UNREACHABLE.
// A probe that cannot fail is not a probe.
//
// Run: TARGET_URL=<live> node diag/diag-reachability-decisive.mjs
import { chromium } from 'playwright';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = Number(process.env.VW || 390);
const VH = Number(process.env.VH || (VW === 320 ? 568 : 844));
const PIN = process.env.PIN || '123456';

const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/report/tax-year', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(900);

const analyse = () => page.evaluate(() => {
  const V = window.innerWidth;
  const out = [];
  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    const tr = table.getBoundingClientRect();
    const anc = [];
    let p = table.parentElement;
    while (p && anc.length < 8) {
      const cs = getComputedStyle(p);
      if (['auto', 'scroll', 'hidden', 'clip'].includes(cs.overflowX)) {
        const pr = p.getBoundingClientRect();
        anc.push({
          tag: p.tagName.toLowerCase(),
          cls: String(p.className || '').slice(0, 52),
          overflowX: cs.overflowX,
          userScrollable: cs.overflowX === 'auto' || cs.overflowX === 'scroll',
          clientWidth: p.clientWidth,
          scrollWidth: p.scrollWidth,
          canPan: (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2,
          boxL: Math.round(pr.left), boxR: Math.round(pr.right),
          radixViewport: p.hasAttribute('data-radix-scroll-area-viewport')
        });
      }
      p = p.parentElement;
    }
    const panner = anc.find(a => a.canPan);
    const clipper = anc.find(a => !a.userScrollable && a.scrollWidth > a.clientWidth + 2);
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 16));
    const lastTh = ths[ths.length - 1];
    const lastR0 = lastTh ? lastTh.getBoundingClientRect().right : tr.right;

    let verdict = 'ok', reason = '';
    if (!panner) {
      if (clipper) {
        verdict = 'UNREACHABLE';
        reason = `NO ancestor can pan; clipped by "${clipper.cls}" (ox=${clipper.overflowX}, cw=${clipper.clientWidth}, sw=${clipper.scrollWidth})`;
      } else if (lastR0 > V + 1) {
        verdict = 'UNREACHABLE';
        reason = `right edge ${Math.round(lastR0)} > viewport ${V}, no scroller`;
      }
    } else {
      const el = (() => { let q = table.parentElement; while (q) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) return q; q = q.parentElement; } return null; })();
      if (el && lastTh) {
        const prevBehaviour = el.style.scrollBehavior;
        const prevLeft = el.scrollLeft;
        el.style.scrollBehavior = 'auto';           // kill the app's `scroll-behavior: smooth`
        el.scrollLeft = 999999;
        const r = lastTh.getBoundingClientRect();
        const onScreen = r.right <= V + 1 && r.left >= -1;
        el.scrollLeft = prevLeft;
        el.style.scrollBehavior = prevBehaviour;
        if (!onScreen) {
          verdict = 'UNREACHABLE';
          reason = `panner "${panner.cls}" scrolls but at max scroll the last header "${names[names.length - 1]}" is still off-screen (right=${Math.round(r.right)} > ${V})`;
        }
      }
    }
    out.push({
      tableW: Math.round(tr.width), tableBox: { l: Math.round(tr.left), r: Math.round(tr.right) },
      panner: panner || null, clipper: clipper || null,
      chain: anc, headers: names, lastRight: Math.round(lastR0), verdict, reason
    });
  }
  return out;
});
// sync helper (page.evaluate cannot await inside a non-async callback)
function await0() { /* layout is flushed synchronously by getBoundingClientRect */ }

let defectRoutes = 0;
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const rows = await analyse();
  const bad = rows.filter(r => r.verdict !== 'ok');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} bad=${bad.length}`);
  for (const b of bad) {
    console.log(`     ${b.verdict}: tableW=${b.tableW} tableBox=${JSON.stringify(b.tableBox)} headers=${JSON.stringify(b.headers)}`);
    console.log(`        panner : ${JSON.stringify(b.panner)}`);
    console.log(`        clipper: ${JSON.stringify(b.clipper)}`);
    console.log(`        reason : ${b.reason}`);
  }
}

// ---------------------------------------------------------------- POSITIVE CONTROL
// Inject a table inside overflow-x:hidden with NO pannable ancestor. The probe MUST flag it.
console.log('\n=== POSITIVE CONTROL (inject an unreachable table; the probe MUST flag it) ===');
{
  await page.goto(BASE + '/report', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const injected = await page.evaluate(() => {
    const src = document.querySelector('table');
    if (!src) return { error: 'no source table' };
    const host = document.createElement('div');
    host.id = 'pc-host';
    host.setAttribute('style', 'width:200px;height:120px;overflow:hidden;position:absolute;top:10px;left:10px;z-index:99999;background:#fee');
    const inner = document.createElement('div');
    inner.setAttribute('style', 'width:900px;height:120px');
    const clone = src.cloneNode(true);
    clone.setAttribute('style', 'width:900px');
    inner.appendChild(clone);
    host.appendChild(inner);
    document.body.appendChild(host);
    return { injected: true };
  });
  await page.waitForTimeout(300);
  const rows = await analyse();
  const pc = rows.find(r => r.tableBox && r.tableBox.l === 10);
  console.log(JSON.stringify({ injected, pcVerdict: pc ? pc.verdict : 'NOT-FOUND', pcReason: pc ? pc.reason : null }, null, 2));
  console.log(pc && pc.verdict === 'UNREACHABLE' ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');
}

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
