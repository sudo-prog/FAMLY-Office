// diag/diag-reachability-final.mjs — FINAL reachability probe (read-back + hit-test).
//
// Two artefacts invalidated the earlier attempts; both are fixed here:
//   A) `html { scroll-behavior: smooth }` (src/index.css:279) makes `el.scrollLeft = X`
//      ANIMATE, so a measurement taken straight afterwards read the PRE-animation
//      position. Fix: set `el.style.scrollBehavior='auto'` first, assign, then READ BACK
//      `el.scrollLeft` and require it to equal the target before trusting the geometry.
//   B) "off-screen" was measured against the WINDOW only. A table can be scrolled to its
//      end and still be invisible if an ANCESTOR clips the scroller (e.g. a Card with
//      overflow-hidden). Fix: after scrolling to the end, HIT-TEST the last header's
//      right-hand edge — if the hit resolves to an ancestor instead of the header, the
//      content is CLIPPED and therefore unreachable, however well the table scrolls.
//
// VERDICT per table:
//   panner = nearest ancestor with overflow-x auto|scroll AND scrollWidth > clientWidth+2
//   - no panner AND a clipping ancestor with scrollWidth > clientWidth
//         => UNREACHABLE  (the classic defect: data in the DOM, no gesture reveals it)
//   - panner exists => scroll to the end (verified by read-back) and require the last
//     column header to be hit-testable at its right edge; otherwise UNREACHABLE.
//
// POSITIVE CONTROL: injects a table inside overflow-x:hidden with no pannable ancestor;
// the probe MUST flag it, otherwise the probe is dead.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-final.mjs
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
    const firstTh = ths[0];
    const lastR0 = lastTh ? lastTh.getBoundingClientRect().right : tr.right;

    let verdict = 'ok', reason = '', detail = {};

    if (!panner) {
      if (clipper) {
        verdict = 'UNREACHABLE';
        reason = `NO ancestor can pan; clipped by "${clipper.cls}" (ox=${clipper.overflowX}, cw=${clipper.clientWidth}, sw=${clipper.scrollWidth})`;
      } else if (lastR0 > V + 1) {
        verdict = 'UNREACHABLE';
        reason = `right edge ${Math.round(lastR0)} > viewport ${V}, no scroller`;
      } else {
        reason = 'fits, no clip';
      }
    } else {
      // scroll the panner to its end, with smooth scrolling disabled, and READ BACK
      const el = (() => { let q = table.parentElement; while (q) { const cs = getComputedStyle(q); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && q.scrollWidth > q.clientWidth + 2) return q; q = q.parentElement; } return null; })();
      const maxScroll = el.scrollWidth - el.clientWidth;
      const prevB = el.style.scrollBehavior, prevL = el.scrollLeft;
      el.style.scrollBehavior = 'auto';
      el.scrollLeft = maxScroll;
      const readBack = el.scrollLeft;
      const r = lastTh ? lastTh.getBoundingClientRect() : null;
      // hit-test the RIGHT EDGE of the last header (the part that gets clipped first)
      let hitOk = false, hitTag = null, hitCls = null;
      if (r) {
        const px = Math.min(V - 1, Math.max(0, r.right - 3));
        const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
        const hit = document.elementFromPoint(px, py);
        hitOk = !!(hit && (hit === lastTh || lastTh.contains(hit)));
        hitTag = hit ? hit.tagName.toLowerCase() : null;
        hitCls = hit ? String(hit.className || '').slice(0, 44) : null;
      }
      detail = { maxScroll, readBack, scrollApplied: readBack >= maxScroll - 2, lastRightAfterScroll: r ? Math.round(r.right) : null, hitOk, hitTag, hitCls };
      el.scrollLeft = prevL;
      el.style.scrollBehavior = prevB;
      if (!detail.scrollApplied) {
        verdict = 'INCONCLUSIVE'; reason = `scroll did not apply (readBack=${readBack}, max=${maxScroll})`;
      } else if (!hitOk) {
        verdict = 'UNREACHABLE';
        reason = `panner "${panner.cls}" scrolls to ${readBack}px but the last header "${names[names.length - 1]}" is still clipped/unreachable (right=${detail.lastRightAfterScroll}, hit=${hitTag} "${hitCls}")`;
      } else {
        reason = 'last column reachable at max scroll';
      }
    }
    out.push({
      tableW: Math.round(tr.width), tableBox: { l: Math.round(tr.left), r: Math.round(tr.right) },
      panner: panner || null, clipper: clipper || null,
      chain: anc, headers: names, lastRight: Math.round(lastR0),
      verdict, reason, detail
    });
  }
  return out;
});

let defectRoutes = 0;
const allFindings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const rows = await analyse();
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  const incon = rows.filter(r => r.verdict === 'INCONCLUSIVE');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : incon.length ? 'INCONC ' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} defect=${bad.length} incon=${incon.length}`);
  for (const b of bad) {
    allFindings.push({ route, ...b });
    console.log(`     UNREACHABLE: tableW=${b.tableW} tableBox=${JSON.stringify(b.tableBox)} headers=${JSON.stringify(b.headers)}`);
    console.log(`        panner : ${JSON.stringify(b.panner)}`);
    console.log(`        clipper: ${JSON.stringify(b.clipper)}`);
    console.log(`        detail : ${JSON.stringify(b.detail)}`);
    console.log(`        reason : ${b.reason}`);
  }
  for (const b of incon) console.log(`     INCONCLUSIVE: ${b.reason} ${JSON.stringify(b.detail)}`);
}

// ---------------------------------------------------------------- POSITIVE CONTROL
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
console.log('SUMMARY ' + JSON.stringify(allFindings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
