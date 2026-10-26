// probe-surfaces.mjs — opens EVERY interactive surface (AI panel, dialogs, sheets, selects,
// dropdown menus, tabs, accordions) at 390x844 on LIVE, then measures the canonical gate
// numbers INSIDE the opened surfaces. A navigate-only crawl structurally cannot see these.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
function resolveLaunch() {
  const d = chromium.executablePath();
  if (fs.existsSync(d)) return { executablePath: d };
  const cache = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  let fb = null;
  try { for (const dir of fs.readdirSync(cache).filter(x => /^chromium-\d+$/.test(x)).sort().reverse()) { for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) { const p = path.join(cache, dir, rel); if (fs.existsSync(p)) { fb = p; break; } } if (fb) break; } } catch {}
  return { executablePath: fb || chromium.executablePath() };
}
const ROUTES = ['/', '/assets', '/transactions', '/vault', '/entities', '/entities/1', '/report', '/projections', '/home-office', '/research', '/tax-report', '/entities/1/tax', '/admin/audit-log', '/notifications', '/settings/bank-feed', '/projections/cash-flow', '/targets', '/report/benchmarks', '/research/watchlist', '/assets/prices', '/estate', '/white-label', '/admin/ocr', '/admin/users', '/report/export-pdf', '/settings'];

const browser = await chromium.launch({ headless: true, ...resolveLaunch() });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = [];
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
for (let r = 0; r < 2; r++) for (const d of PIN) { await page.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d); await page.waitForTimeout(180); }
await page.waitForTimeout(700);

const out = {};
for (const route of ROUTES) {
  errs.length = 0;
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1600);

  // Open every interactive surface we can find, one at a time, measuring after each.
  const found = await page.evaluate(() => {
    const list = [];
    // AI panel
    [...document.querySelectorAll('button')].forEach((b, i) => {
      const t = ((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '')).trim();
      const r = b.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (/^(ai|ask|quick ask|ai chat|sparkles)$/i.test(t) || /ai chat/i.test(t)) list.push({ kind: 'ai', i, txt: t.slice(0, 30) });
    });
    // any button with aria-haspopup / aria-expanded
    [...document.querySelectorAll('[aria-haspopup], [aria-expanded]')].forEach((b, i) => list.push({ kind: 'popup', i, txt: ((b.getAttribute('aria-label') || '') + (b.textContent || '')).trim().slice(0, 30) }));
    // tabs
    [...document.querySelectorAll('[role="tab"], .tab, [cmdk-item]')].forEach((b, i) => list.push({ kind: 'tab', i, txt: (b.textContent || '').trim().slice(0, 30) }));
    // dialog triggers (heuristic: buttons whose text looks like an action)
    const triggers = ['add', 'new', 'create', 'edit', 'upload', 'import', 'settings', 'filters', 'filter', 'export', 'generate', 'send', 'invite', 'manage', 'assign'];
    [...document.querySelectorAll('button')].forEach((b, i) => {
      const t = (b.textContent || '').trim().toLowerCase();
      const r = b.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (triggers.some(k => t === k || t.startsWith(k + ' '))) list.push({ kind: 'dialog', i, txt: (b.textContent || '').trim().slice(0, 30) });
    });
    return list.slice(0, 12);
  });

  const surfaceResults = [];
  for (const f of found) {
    try {
      const clicked = await page.evaluate(({ kind, i }) => {
        let el = null;
        if (kind === 'ai') { [...document.querySelectorAll('button')].forEach((b, j) => { const t = ((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '')).trim(); const r = b.getBoundingClientRect(); if (j === i && r.width > 0 && /ai|spark/i.test(t)) el = b; }); }
        else if (kind === 'popup') { const all = [...document.querySelectorAll('[aria-haspopup], [aria-expanded]')]; el = all[i]; }
        else if (kind === 'tab') { const all = [...document.querySelectorAll('[role="tab"], .tab, [cmdk-item]')]; el = all[i]; }
        else { const all = [...document.querySelectorAll('button')]; el = all[i]; }
        if (!el) return false;
        el.click();
        return true;
      }, f);
      if (!clicked) continue;
      await page.waitForTimeout(900);

      // Radix portals render in a body-level portal — measure everything visible
      const m = await page.evaluate(() => {
        const doc = document.documentElement;
        const pageOv = Math.max(0, doc.scrollWidth - doc.clientWidth);
        const sel = 'button, a[href], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="switch"], input:not([type="hidden"]), select, textarea, [cmdk-item], [data-radix-collection-item], [data-state]';
        let taps = 0; const small = [];
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
          taps++;
          if (r.height < 43.5 || r.width < 43.5) {
            const t = el.closest('[role="dialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper],form') ? 'surface' : 'page';
            small.push({ tag: el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height), where: t, cls: (el.className || '').toString().slice(0, 45), txt: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 18) });
          }
        }
        // elements overflowing the viewport
        const off = [];
        for (const el of document.querySelectorAll('*')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          if (r.right > window.innerWidth + 1 || r.left < -1) {
            let a = el.parentElement, scrollA = false;
            while (a) { const ac = getComputedStyle(a); if (ac.overflowX === 'auto' || ac.overflowX === 'scroll') { scrollA = true; break; } a = a.parentElement; }
            if (!scrollA) off.push({ tag: el.tagName.toLowerCase(), left: Math.round(r.left), right: Math.round(r.right), cls: (el.className || '').toString().slice(0, 40) });
          }
        }
        return { taps, small: small.slice(0, 6), pageOv, off: off.slice(0, 5) };
      });
      surfaceResults.push({ ...f, ...m });
      // close
      await page.evaluate(() => {
        const cb = document.querySelector('[aria-label="Close"], [aria-label="Close menu"]');
        if (cb) cb.click(); else document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(300);
    } catch (e) { surfaceResults.push({ ...f, err: String(e).slice(0, 80) }); }
  }
  out[route] = { surfaces: surfaceResults.length, consoleErrs: errs.length, findings: surfaceResults.filter(s => s.small && s.small.length || s.pageOv > 0 || (s.off && s.off.length) || s.err) };
}
fs.writeFileSync('verify-report-surfaces.json', JSON.stringify(out, null, 1));
let flagged = 0;
for (const [r, v] of Object.entries(out)) {
  if (v.findings.length || v.consoleErrs) { flagged++; console.log(`FLAG ${r} surfaces=${v.surfaces} consoleErrs=${v.consoleErrs}`); v.findings.forEach(f => console.log(`   [${f.kind}] "${f.txt}" taps=${f.taps} small=${f.small?.length ?? 0} pageOv=${f.pageOv} off=${f.off?.length ?? 0} ${f.err || ''}`)); v.findings.forEach(f => (f.small || []).forEach(s => console.log(`       ${s.tag} ${s.w}x${s.h} ${s.where} "${s.txt}" ${s.cls}`))); }
}
console.log(`\nROUTES=${ROUTES.length} FLAGGED=${flagged}`);
await browser.close();
