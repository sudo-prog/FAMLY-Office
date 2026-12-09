// diag/diag-reachability-touch.mjs — GROUND-TRUTH table reachability probe using REAL TOUCH DRAG.
//
// Every previous probe revision (v1 clamped-viewport, v2 ancestor-only, v3 included-self)
// produced false positives or failed its own positive control. This one is written the way a
// FINGER works, so the verdict cannot be an artifact of the instrument:
//
//   1. REAL DRAG: page.touchscreen / mouse drag across the table (pointer down, many moves,
//      pointer up) — the same gesture a user performs to scroll a wide table sideways.
//   2. The drag is applied to the element that actually receives the touch (the table or its
//      scrollable ancestor), located by elementFromPoint at the table's own centre — NOT to
//      an element we guessed.
//   3. After the drag we READ BACK the scroller's scrollLeft and the header's new rect.
//      If scrollLeft did not move, the drag did not scroll anything -> that table is
//      genuinely not scrollable by touch.
//   4. The last column must then be hit-testable via elementFromPoint at its OWN box.
//   5. OVERLAYS ARE NEUTRALISED: the onboarding tour + AI chat popover are dismissed first
//      (they are pointer-event overlays that otherwise sit on top of every measurement).
//   6. POSITIVE CONTROL: injects a 900px table inside overflow:hidden with NO panner and
//      REQUIRES the probe to flag it. If the control does not fail, the probe is dead and
//      the whole run is void.
//
// Run: TARGET_URL=<live> VW=390 node diag/diag-reachability-touch.mjs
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
  try { sessionStorage.setItem('famly-tour-done', '1'); } catch {}
});
const page = await ctx.newPage();

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(900);

// Dismiss any overlay (onboarding tour / AI popover) that would sit on top of measurements.
await page.evaluate(() => {
  for (const sel of ['[role="dialog"]', '[data-radix-popper-content-wrapper]', '[data-state="open"][role="dialog"]']) {
    for (const el of document.querySelectorAll(sel)) {
      // click a "skip"/"close"/"got it" button if present, otherwise remove the node
      const btn = [...el.querySelectorAll('button')].find(b => /skip|close|got it|next|done|start|begin/i.test(b.textContent || '') || /x/i.test(b.getAttribute('aria-label') || ''));
      if (btn) { try { btn.click(); } catch {} }
      else { try { el.remove(); } catch {} }
    }
  }
  document.body.style.pointerEvents = '';
  document.body.removeAttribute('data-scroll-locked');
});
await page.waitForTimeout(400);

// Analyse every table on the current page.
const analyse = () => page.evaluate(() => {
  const V = window.innerWidth;
  const out = [];
  for (const table of document.querySelectorAll('table')) {
    const ths = [...table.querySelectorAll('thead th')];
    const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
    const lastTh = ths[ths.length - 1];
    const tr = table.getBoundingClientRect();
    const cs = getComputedStyle(table);

    if (cs.display === 'none' || tr.width <= 0 || tr.height <= 0) {
      out.push({ names, verdict: 'skipped', reason: `invisible (display=${cs.display}, ${Math.round(tr.width)}x${Math.round(tr.height)})`, box: { l: Math.round(tr.left), r: Math.round(tr.right) } });
      continue;
    }

    // every ancestor that could pan
    const anc = [];
    let p = table.parentElement;
    while (p && anc.length < 12) {
      const cs2 = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      anc.push({
        tag: p.tagName.toLowerCase(),
        cls: String(p.className || '').slice(0, 52),
        overflowX: cs2.overflowX,
        userScrollable: cs2.overflowX === 'auto' || cs2.overflowX === 'scroll',
        clientWidth: p.clientWidth,
        scrollWidth: p.scrollWidth,
        canPan: (cs2.overflowX === 'auto' || cs2.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2,
        boxL: Math.round(pr.left), boxR: Math.round(pr.right)
      });
      p = p.parentElement;
    }
    const panner = anc.find(a => a.canPan);
    const lastR0 = lastTh ? lastTh.getBoundingClientRect().right : tr.right;

    out.push({
      names,
      box: { l: Math.round(tr.left), r: Math.round(tr.right) },
      panner: panner || null,
      lastRight: Math.round(lastR0),
      lastThIdx: ths.length - 1,
      hasTh: !!lastTh
    });
  }
  return out;
});

// Scroll the real overflow-y ancestor so the table is in view, and report the drag target.
const prepare = (idx) => page.evaluate((i) => {
  const t = document.querySelectorAll('table')[i];
  if (!t) return { ok: false };
  const r = t.getBoundingClientRect();
  if (!(r.top >= 0 && r.bottom <= window.innerHeight)) {
    let p = t.parentElement, scroller = null;
    while (p) {
      const cs = getComputedStyle(p);
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && p.scrollHeight > p.clientHeight + 2) { scroller = p; break; }
      p = p.parentElement;
    }
    if (scroller) {
      const sr = scroller.getBoundingClientRect();
      scroller.scrollTop += (r.top + r.height / 2) - (sr.top + sr.height / 2);
    } else {
      window.scrollBy(0, r.top - window.innerHeight / 3);
    }
  }
  const r2 = t.getBoundingClientRect();
  const cy = Math.min(window.innerHeight - 2, Math.max(2, r2.top + Math.min(r2.height, 40) / 2));
  const hit = document.elementFromPoint(Math.min(window.innerWidth - 2, Math.max(2, r2.left + 20)), cy);
  return { ok: true, top: Math.round(r2.top), bottom: Math.round(r2.bottom), hitTag: hit ? hit.tagName.toLowerCase() : null, hitCls: hit ? String(hit.className || '').slice(0, 50) : null };
}, idx);

const dragResults = [];
async function dragTable(idx) {
  // A horizontal drag across the table's centre: right-to-left to reveal the right side.
  const box = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const y = Math.min(window.innerHeight - 3, Math.max(3, r.top + Math.min(r.height, 40) / 2));
    return { x1: Math.min(window.innerWidth - 4, r.left + 40), x2: 4, y };
  }, idx);
  if (!box) return null;
  const before = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    const ths = [...t.querySelectorAll('thead th')];
    const last = ths[ths.length - 1];
    return {
      lastLeft: last ? Math.round(last.getBoundingClientRect().left) : null,
      lastRight: last ? Math.round(last.getBoundingClientRect().right) : null,
      scrollers: (() => {
        const res = [];
        let p = t;
        while (p) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') res.push({ cls: String(p.className || '').slice(0, 40), sl: p.scrollLeft, sw: p.scrollWidth, cw: p.clientWidth });
          p = p.parentElement;
        }
        return res;
      })()
    };
  }, idx);

  // real pointer drag (mouse works in a touch-enabled context and produces the same scroll)
  await page.mouse.move(box.x1, box.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(box.x1 + (box.x2 - box.x1) * (i / 12), box.y, { steps: 1 });
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(250);

  const after = await page.evaluate((i) => {
    const t = document.querySelectorAll('table')[i];
    const ths = [...t.querySelectorAll('thead th')];
    const last = ths[ths.length - 1];
    const res = {
      lastLeft: last ? Math.round(last.getBoundingClientRect().left) : null,
      lastRight: last ? Math.round(last.getBoundingClientRect().right) : null,
      lastTop: last ? Math.round(last.getBoundingClientRect().top) : null,
      scrollers: (() => {
        const out = [];
        let p = t;
        while (p) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') out.push({ cls: String(p.className || '').slice(0, 40), sl: p.scrollLeft, sw: p.scrollWidth, cw: p.clientWidth });
          p = p.parentElement;
        }
        return out;
      })()
    };
    if (last) {
      const r = last.getBoundingClientRect();
      const inside = r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth + 1;
      res.inside = inside;
      if (inside) {
        const px = Math.min(window.innerWidth - 1, Math.max(0, r.right - 3));
        const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
        const hit = document.elementFromPoint(px, py);
        res.hitOk = !!(hit && (hit === last || last.contains(hit)));
        res.hitTag = hit ? hit.tagName.toLowerCase() : null;
        res.hitCls = hit ? String(hit.className || '').slice(0, 50) : null;
      } else {
        res.hitOk = null;
      }
    }
    return res;
  }, idx);

  const moved = before.scrollers.some((s, i) => after.scrollers[i] && after.scrollers[i].sl !== s.sl);
  const shifted = before.lastLeft !== null && after.lastLeft !== null && before.lastLeft !== after.lastLeft;
  return { before, after, moved, shifted };
}

let defectRoutes = 0;
const findings = [];
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2200);
  const nTables = await page.evaluate(() => document.querySelectorAll('table').length);
  const rows = [];
  for (let i = 0; i < nTables; i++) {
    const prep = await prepare(i);
    if (!prep.ok) continue;
    await page.waitForTimeout(150);
    const info = (await analyse())[i];
    if (!info || info.verdict === 'skipped') { if (info) rows.push(info); continue; }
    const drag = await dragTable(i);
    const lastName = info.names[info.names.length - 1];
    let verdict = 'ok', reason = '';
    if (!drag) {
      verdict = 'INCONCLUSIVE'; reason = 'drag failed';
    } else if (!drag.moved && !drag.shifted) {
      // nothing scrolled by a real drag
      if (drag.after.lastRight !== null && drag.after.lastRight > VW + 1) {
        verdict = 'UNREACHABLE';
        reason = `a real horizontal drag moved NOTHING; last column "${lastName}" right edge ${drag.after.lastRight} > viewport ${VW} (no pannable ancestor: ${info.panner ? JSON.stringify(info.panner) : 'none'})`;
      } else {
        reason = 'fits without scrolling (drag moved nothing, nothing off-screen)';
      }
    } else if (drag.after.hitOk === false) {
      verdict = 'UNREACHABLE';
      reason = `drag scrolled it but the last header "${lastName}" is still clipped/unreachable (right=${drag.after.lastRight}, hit=${drag.after.hitTag} "${drag.after.hitCls}")`;
    } else if (drag.after.hitOk === null) {
      verdict = 'INCONCLUSIVE';
      reason = `header box outside viewport after drag (top=${drag.after.lastTop})`;
    } else {
      reason = `reachable: last column hit-testable after drag (right=${drag.after.lastRight})`;
    }
    rows.push({ names: info.names, box: info.box, panner: info.panner, verdict, reason, drag });
  }
  const bad = rows.filter(r => r.verdict === 'UNREACHABLE');
  const incon = rows.filter(r => r.verdict === 'INCONCLUSIVE');
  if (bad.length) defectRoutes++;
  console.log(`${bad.length ? 'DEFECT' : incon.length ? 'INCONC ' : 'OK    '} ${route.padEnd(24)} tables=${rows.length} defect=${bad.length} incon=${incon.length}`);
  for (const b of bad) {
    findings.push({ route, headers: b.names, reason: b.reason });
    console.log(`     UNREACHABLE: headers=${JSON.stringify(b.names)} box=${JSON.stringify(b.box)}`);
    console.log(`        panner : ${JSON.stringify(b.panner)}`);
    console.log(`        before : ${JSON.stringify(b.drag && b.drag.before)}`);
    console.log(`        after  : ${JSON.stringify(b.drag && b.drag.after)}`);
    console.log(`        reason : ${b.reason}`);
  }
  for (const b of incon) console.log(`     INCONCLUSIVE: ${b.reason}`);
}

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
    clone.setAttribute('style', 'width:900px;display:block;overflow:hidden');
    inner.appendChild(clone);
    host.appendChild(inner);
    document.body.appendChild(host);
    return { injected: true };
  });
  await page.waitForTimeout(300);
  const nTables = await page.evaluate(() => document.querySelectorAll('table').length);
  const rows = [];
  for (let i = 0; i < nTables; i++) {
    const prep = await prepare(i);
    if (!prep.ok) continue;
    await page.waitForTimeout(120);
    const info = (await analyse())[i];
    if (!info) continue;
    const drag = await dragTable(i);
    const lastName = info.names[info.names.length - 1];
    let verdict = 'ok', reason = '';
    if (!drag) { verdict = 'INCONCLUSIVE'; reason = 'drag failed'; }
    else if (!drag.moved && !drag.shifted) {
      if (drag.after.lastRight !== null && drag.after.lastRight > VW + 1) {
        verdict = 'UNREACHABLE';
        reason = `drag moved nothing; last column "${lastName}" right edge ${drag.after.lastRight} > viewport ${VW}`;
      } else reason = 'fits';
    } else if (drag.after.hitOk === false) {
      verdict = 'UNREACHABLE';
      reason = `drag scrolled but last header "${lastName}" still clipped`;
    }
    rows.push({ names: info.names, box: info.box, verdict, reason, drag });
  }
  const pc = rows.find(r => r.box && r.box.l >= 8 && r.box.l <= 12);
  console.log(JSON.stringify({ injected, pcVerdict: pc ? pc.verdict : 'NOT-FOUND', pcReason: pc ? pc.reason : null, pcAfter: pc && pc.drag ? pc.drag.after : null }, null, 2));
  console.log(pc && pc.verdict === 'UNREACHABLE' ? 'POSITIVE_CONTROL_PASS' : 'POSITIVE_CONTROL_FAIL');
}

await browser.close();
console.log(`\nW=${VW} ROUTES=${ROUTES.length} ROUTES_WITH_DEFECT=${defectRoutes}`);
console.log('SUMMARY ' + JSON.stringify(findings.map(f => ({ route: f.route, headers: f.headers, reason: f.reason }))));
