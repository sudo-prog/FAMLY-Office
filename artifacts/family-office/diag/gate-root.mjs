// gate-root.mjs — focused root-cause probe for the 2026-10-26 overnight regression.
// The overnight gate-tapscan run read: / -> realOff=19 smallTaps=13 docOvf=163 consoleErrs=6,
// and every other route consoleErrs=1 (the PIN-login 404). Prior run (2026-10-25 03:37) read
// 0/0/0 across all 27 routes. This probe dumps, for `/`, the actual computed styles, the PIN
// handler, and the full off/small lists so the defect can be diagnosed rather than guessed.
import { chromium } from 'playwright';
import fs from 'fs';

const BASE = (process.env.TARGET_URL || 'https://family-office.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = [];
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push('PE:' + e.message));
page.on('response', r => { if (r.status() >= 400) errs.push('HTTP' + r.status() + ' ' + r.url()); });

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
await page.waitForTimeout(2500);

const info = await page.evaluate(() => {
  const pick = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      cls: (el.getAttribute('class') || '').slice(0, 90),
      text: (el.textContent || '').trim().slice(0, 40),
      rect: { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) },
      style: { display: cs.display, position: cs.position, minHeight: cs.minHeight, height: cs.height, overflowX: cs.overflowX, visibility: cs.visibility },
    };
  };
  const root = document.getElementById('root');
  const html = document.documentElement, body = document.body;
  const buttons = [...document.querySelectorAll('button')].map(pick);
  return {
    doc: { htmlW: html.clientWidth, htmlScrollW: html.scrollWidth, bodyW: body.clientWidth, bodyScrollW: body.scrollWidth },
    root: root ? pick(root) : null,
    bodyChildren: [...body.children].map(pick),
    buttons,
    navLinks: [...document.querySelectorAll('nav a')].map(pick),
    pinButtons: buttons.filter(b => /^[0-9]$/.test(b.text)),
  };
});

console.log('=== ERRORS ===');
errs.slice(0, 12).forEach(e => console.log('  ' + e.slice(0, 180)));
console.log('=== DOC ===');
console.log(JSON.stringify(info.doc));
console.log('=== ROOT ===');
console.log(JSON.stringify(info.root, null, 1));
console.log('=== BODY CHILDREN ===');
info.bodyChildren.forEach(c => console.log('  ' + JSON.stringify(c)));
console.log('=== BUTTONS (' + info.buttons.length + ') ===');
info.buttons.forEach(b => console.log('  ' + JSON.stringify(b)));
console.log('=== PIN BUTTONS ===');
info.pinButtons.forEach(b => console.log('  ' + JSON.stringify(b)));
console.log('=== NAV LINKS ===');
info.navLinks.forEach(b => console.log('  ' + JSON.stringify(b)));
await browser.close();
