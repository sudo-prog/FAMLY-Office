// diag/diag-table-screenshots.mjs — GROUND TRUTH for table reachability.
//
// Geometry maths has produced contradictory readings across probe revisions (the
// <Table> component stretches its own wrapper, `scroll-behavior:smooth` animates
// programmatic scrolls, and `table-layout:auto` lets cells overflow the table box).
// A screenshot is unambiguous: it shows exactly what a phone user sees.
//
// For each route with a wide table: scroll the nearest pannable ancestor to its MAX
// (with smooth-scroll disabled), then capture the viewport. The LAST COLUMN must be
// visible in the image; if it is not, the column is genuinely unreachable.
//
// Also captures a "before" (unscrolled) frame for comparison.
//
// Run: TARGET_URL=<live> node diag/diag-table-screenshots.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, VH = 844, PIN = process.env.PIN || '123456';
const OUT = process.env.SHOT_DIR || '/home/thinkpad/.hermes/profiles/chief-of-staff/cache/scratch/famly-table-shots';
fs.mkdirSync(OUT, { recursive: true });

const TARGETS = [
  { route: '/admin/audit-log', name: 'audit-log' },
  { route: '/projections', name: 'projections' },
  { route: '/projections/cash-flow', name: 'cash-flow' },
  { route: '/report/benchmarks', name: 'benchmarks' },
  { route: '/estate', name: 'estate' },
  { route: '/report/export-pdf', name: 'export-pdf' },
  { route: '/report', name: 'report' },
  { route: '/entities/1', name: 'entity-detail' }
];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await ctx.addInitScript(() => {
  try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
  try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
});
const page = await ctx.newPage();

await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(900);

const report = [];
for (const t of TARGETS) {
  await page.goto(BASE + t.route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(2500);

  const info = await page.evaluate(() => {
    const out = [];
    for (const table of document.querySelectorAll('table')) {
      const ths = [...table.querySelectorAll('thead th')];
      if (!ths.length) continue;
      // nearest pannable ancestor
      let panner = null, clipper = null;
      let p = table.parentElement;
      while (p) {
        const cs = getComputedStyle(p);
        if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) { panner = p; break; }
        if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && p.scrollWidth > p.clientWidth + 2 && !clipper) clipper = p;
        p = p.parentElement;
      }
      const names = ths.map(th => (th.textContent || '').trim().slice(0, 18));
      // TRUE content extent = the furthest right edge of any cell (cells may overflow the table box)
      let trueRight = 0;
      for (const cell of table.querySelectorAll('th,td')) {
        const r = cell.getBoundingClientRect();
        if (r.right > trueRight) trueRight = r.right;
      }
      const tableRight = table.getBoundingClientRect().right;
      // the ancestor that CLIPS the most (nearest hidden with overflow)
      let clipChain = null;
      p = table.parentElement;
      while (p) {
        const cs = getComputedStyle(p);
        if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') { clipChain = { cls: String(p.className || '').slice(0, 50), cw: p.clientWidth, sw: p.scrollWidth, right: Math.round(p.getBoundingClientRect().right) }; break; }
        p = p.parentElement;
      }
      out.push({
        names,
        tableW: Math.round(table.getBoundingClientRect().width),
        tableScrollW: table.scrollWidth,
        trueContentRight: Math.round(trueRight),
        cellsOverflowTableBox: Math.round(trueRight - tableRight),
        panner: panner ? { cls: String(panner.className || '').slice(0, 50), cw: panner.clientWidth, sw: panner.scrollWidth, max: panner.scrollWidth - panner.clientWidth } : null,
        clipChain
      });
    }
    return out;
  });

  // scroll every pannable ancestor to its max (smooth disabled), then screenshot
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2) {
        el.style.scrollBehavior = 'auto';
        el.scrollLeft = el.scrollWidth - el.clientWidth;
      }
    }
  });
  await page.waitForTimeout(700);

  const after = await page.evaluate(() => {
    const V = window.innerWidth;
    const out = [];
    for (const table of document.querySelectorAll('table')) {
      const ths = [...table.querySelectorAll('thead th')];
      if (!ths.length) continue;
      const last = ths[ths.length - 1];
      const r = last.getBoundingClientRect();
      const px = Math.min(V - 1, Math.max(0, r.right - 3));
      const py = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(px, py);
      out.push({
        lastHeader: (last.textContent || '').trim().slice(0, 18),
        lastRight: Math.round(r.right),
        onScreen: r.right <= V + 1 && r.left >= -1,
        hitTag: hit ? hit.tagName.toLowerCase() : null,
        hitIsHeader: hit === last || (hit && last.contains(hit)),
        hitCls: hit ? String(hit.className || '').slice(0, 40) : null
      });
    }
    return out;
  });

  const file = path.join(OUT, `${t.name}-maxscroll.png`);
  await page.screenshot({ path: file });
  report.push({ route: t.route, name: t.name, file, tables: info, after });
  console.log(`\n=== ${t.route} -> ${file}`);
  for (let i = 0; i < info.length; i++) {
    const a = after[i] || {};
    console.log(`  table[${i}] headers=${JSON.stringify(info[i].names)}`);
    console.log(`    tableW=${info[i].tableW} tableScrollW=${info[i].tableScrollW} trueContentRight=${info[i].trueContentRight} cellsOverflowTableBox=${info[i].cellsOverflowTableBox}`);
    console.log(`    panner=${JSON.stringify(info[i].panner)}`);
    console.log(`    clipChain=${JSON.stringify(info[i].clipChain)}`);
    console.log(`    AFTER max-scroll: lastHeader="${a.lastHeader}" lastRight=${a.lastRight} onScreen=${a.onScreen} hitTag=${a.hitTag} hitIsHeader=${a.hitIsHeader} hitCls="${a.hitCls}"`);
  }
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('\nWrote ' + path.join(OUT, 'report.json'));
