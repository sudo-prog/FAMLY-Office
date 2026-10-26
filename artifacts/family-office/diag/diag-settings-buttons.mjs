// diag-settings-buttons.mjs — capture the 43x43 flagged buttons on /settings: which dialog,
// what text, and are they genuine controls the gate can act on?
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
await page.goto(BASE + '/settings', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(2200);

// open the first few triggers so the flagged buttons exist, then measure
for (let i = 0; i < 6; i++) {
  const label = await page.evaluate((idx) => {
    const btns = [...document.querySelectorAll('button,[role=button]')].filter(b => {
      const r = b.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const t = (b.getAttribute('aria-label') || b.textContent || '').trim().toLowerCase();
      if (!t || b.disabled) return false;
      if (b.getAttribute('aria-expanded') === 'true') return false;
      return true;
    });
    if (!btns[idx]) return null;
    btns[idx].scrollIntoView({ block: 'center' });
    btns[idx].click();
    return (btns[idx].getAttribute('aria-label') || btns[idx].textContent || '').trim().slice(0, 30);
  }, i);
  if (!label) break;
  await page.waitForTimeout(600);
  const flagged = await page.evaluate(() => {
    const SEL = 'button,a,[role=button],[role=tab],[role=option],input,select,textarea,[cmdk-item],.tab';
    const out = [];
    for (const el of document.querySelectorAll('*')) {
      if (el.closest('svg')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.top > window.innerHeight + 80 || r.bottom < -80) continue;
      const cs = getComputedStyle(el);
      if (!(el.matches(SEL) || cs.cursor === 'pointer')) continue;
      if (!el.matches(SEL) && el.closest(SEL)) continue;
      if ([...el.children].some(c => (c.matches(SEL) || getComputedStyle(c).cursor === 'pointer') && !c.closest('svg'))) continue;
      if (r.width >= 44 && r.height >= 44) continue;
      if (!el.matches('button,a,input,select,textarea,[role=button],[role=tab],[role=option],[cmdk-item]')) continue;
      out.push({ tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || '', w: Math.round(r.width), h: Math.round(r.height), txt: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 22), cls: String(el.getAttribute('class') || '').slice(0, 50) });
    }
    return out;
  });
  if (flagged.length) {
    console.log('OPENED "' + label + '" -> flagged REAL controls:');
    flagged.forEach(f => console.log('   ' + JSON.stringify(f)));
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
}
await browser.close();
