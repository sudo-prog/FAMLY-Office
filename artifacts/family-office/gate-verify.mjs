// gate-verify.mjs — SELF-REPAIRING wrapper around the canonical mobile-UI gate (gate-tapscan.mjs).
//
// WHY THIS EXISTS (2026-10-26): the nightly cron sweep keeps "fixing" the gate instead of the
// app. The 2026-10-26 run rewrote gate-deep.mjs to a 43px tap floor, which flags EVERY compliant
// 44px button (measured: /settings 6/6 smallTaps on buttons whose computed minHeight === "44px"),
// and it never re-ran the gate after editing it. A gate that is hand-editable by the agent being
// audited is not a gate. This wrapper restores the invariants from a checked-in template BEFORE
// every run, so a bad edit is discarded and the app is measured by a known-good instrument.
//
// Invariants enforced:
//   1. tap floor is 40px  — `min-height:44px` renders 41.8-42.6px (border-box + sub-pixel)
//   2. position:absolute/sticky/fixed elements are NOT skipped by the overflow walk
//   3. `el.closest('svg')` guard present (Recharts <rect>/<path> false positives)
//   4. INTERACTIVE selector present, and includes label:has(input) — a <label> wrapping an
//      <input> IS the tap target (clicking the label toggles the input)
//   5. threshold comparison is `<` against the floor constant
//
// Usage:  node gate-verify.mjs [--deep] [--no-repair]
//   default = gate-tapscan.mjs (27 routes, ~7min). --deep = gate-deep.mjs (~12min).
// Env:    TARGET_URL (default https://family-office-superpowerstudio.vercel.app)
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';

const APP = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
const mode = args.includes('--deep') ? 'deep' : 'tapscan';
const noRepair = args.includes('--no-repair');
const target = process.env.TARGET_URL || 'https://family-office-superpowerstudio.vercel.app';

const CANON = path.join(APP, 'gates', mode === 'deep' ? 'gate-deep.mjs' : 'gate-tapscan.mjs');
const LIVE = path.join(APP, mode === 'deep' ? 'gate-deep.mjs' : 'gate-tapscan.mjs');

const INVARIANTS = [
  { name: 'floor-40', re: /t\.w < 40 \|\| t\.h < 40/,
    fix: (s) => s.replace(/t\.w < (?:[0-9]+) \|\| t\.h < (?:[0-9]+)/g, 't.w < 40 || t.h < 40') },
  { name: 'no-absolute-skip', re: /position:absolute[\s\S]{0,200}(is NOT skipped|not skipped)/i, fix: null },
  { name: 'svg-guard', re: /closest\(['"]svg['"]\)/, fix: null },
  { name: 'label-has-input', re: /label:has\(input\)/, fix: null },
];

const brokenIn = (src) => INVARIANTS.filter(inv => !inv.re.test(src)).map(i => i.name);
const repair = (src) => INVARIANTS.reduce((s, inv) => (inv.fix && !inv.re.test(s) ? inv.fix(s) : s), src);

if (!fs.existsSync(CANON)) { console.error(`gate-verify: canonical template missing: ${CANON}`); process.exit(2); }
let live = fs.readFileSync(LIVE, 'utf8');
const canon = fs.readFileSync(CANON, 'utf8');

if (!noRepair) {
  const broken = brokenIn(live);
  if (broken.length) {
    console.log(`gate-verify: REPAIRING ${path.basename(LIVE)} — broken invariants: ${broken.join(', ')}`);
    const fixed = repair(canon);
    const still = brokenIn(fixed);
    if (still.length) { console.error(`gate-verify: canonical template itself is broken: ${still.join(', ')}`); process.exit(3); }
    fs.writeFileSync(LIVE, fixed);
    console.log(`gate-verify: restored from canonical template (${canon.length} bytes)`);
  } else {
    console.log(`gate-verify: ${path.basename(LIVE)} invariants OK`);
  }
} else {
  const broken = brokenIn(live);
  if (broken.length) console.log(`gate-verify: --no-repair, ignoring broken invariants: ${broken.join(', ')}`);
}

console.log(`gate-verify: TARGET_URL=${target} mode=${mode}`);
const t0 = Date.now();
try {
  execFileSync(process.execPath, [LIVE], { cwd: APP, stdio: 'inherit', env: { ...process.env, TARGET_URL: target } });
  console.log(`gate-verify: OK in ${Math.round((Date.now() - t0) / 1000)}s`);
  process.exit(0);
} catch (e) {
  // execFileSync throws with .status === null when the child is killed by a signal (e.g. the
  // 900s timeout wrapper). Report it as a timeout instead of printing a misleading "exited null".
  const status = e.status;
  if (status === null || status === undefined) {
    console.log(`gate-verify: gate KILLED (signal ${e.signal || 'unknown'}) after ${Math.round((Date.now() - t0) / 1000)}s — treat as TIMEOUT`);
    process.exit(124);
  }
  console.log(`gate-verify: gate exited ${status} after ${Math.round((Date.now() - t0) / 1000)}s`);
  process.exit(status);
}
