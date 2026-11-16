// diag/dbg-unlock.mjs — PROVE the harness blindness: state.json carries no unlock (unlock lives
// in sessionStorage, which Playwright storageState does NOT persist). Compare a route measured
// (A) with the gates' current approach vs (B) with an init script that sets the unlock flags.
import { chromium } from 'playwright';
const BASE = (process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app').replace(/\/$/, '');
const VW = 390, PIN = process.env.PIN || '123456';
const browser = await chromium.launch({ headless: true });

async function login() {
  const ctx = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true });
  const up = await ctx.newPage();
  await up.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await up.waitForTimeout(1500);
  for (let r = 0; r < 2; r++) for (const d of PIN) {
    await up.evaluate(x => { const b = [...document.querySelectorAll('button')].find(b => b.textContent && b.textContent.trim() === x); if (b) b.click(); }, d);
    await up.waitForTimeout(200);
  }
  await up.waitForTimeout(900);
  await ctx.storageState({ path: 'state.json' });
  await ctx.close();
}

const probe = async (page, label) => {
  const info = await page.evaluate(() => ({
    locked: /is locked|Enter PIN|Create Your PIN/i.test(document.body.innerText || ''),
    tour: /Welcome to FAMLY-Office/i.test(document.body.innerText || ''),
    h1: (document.querySelector('h1')?.textContent || '').trim().slice(0, 60),
    mainText: (document.querySelector('main')?.innerText || '').replace(/\s+/g, ' ').slice(0, 180),
    tabs: document.querySelectorAll('[role=tab]').length,
    buttons: document.querySelectorAll('button').length,
    sel: document.querySelectorAll('button[role=combobox]').length,
  }));
  console.log(label, JSON.stringify(info, null, 2));
};

// (A) current approach: storageState only
await login();
{
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
  const p = await c.newPage();
  await p.goto(BASE + '/assets', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForTimeout(2500);
  await probe(p, 'A_current(storageState-only)');
  await c.close();
}

// (B) fixed approach: init script sets the session/local flags BEFORE app JS runs
{
  const c = await browser.newContext({ viewport: { width: VW, height: 844 }, hasTouch: true, isMobile: true, storageState: 'state.json' });
  await c.addInitScript(() => {
    try { sessionStorage.setItem('fo-unlocked', '1'); } catch {}
    try { localStorage.setItem('famly-onboarding-done', 'true'); } catch {}
  });
  const p = await c.newPage();
  await p.goto(BASE + '/assets', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForTimeout(3500);
  await probe(p, 'B_fixed(initScript-unlock)');
  await p.screenshot({ path: 'diag/assets-unlocked.png' }).catch(() => {});
  await c.close();
}

await browser.close();
