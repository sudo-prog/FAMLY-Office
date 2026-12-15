import { test } from "node:test";
import assert from "node:assert/strict";
import { runFinssecSweep } from "../engine";
import { FINSEC_STEPS } from "../steps";

test("step definitions: exactly 15 in the required order with required modes", () => {
  assert.equal(FINSEC_STEPS.length, 15);
  assert.deepEqual(
    FINSEC_STEPS.map((s) => s.id),
    ["discovery", "pii-sweep", "broker-audit", "sanctions-pep", "redaction", "cache-wipe", "browser-cleanup", "ai-training", "face-search", "dark-web", "ai-threat", "overlap", "report", "seal", "done"],
  );
  assert.deepEqual(
    FINSEC_STEPS.map((s) => s.label),
    ["Discovery Scan", "Email/Phone/Username Sweep", "Data Broker Audit", "Sanctions/PEP Check", "Presidio Redaction Pass", "Device & App Cache Wipe", "Browser & Email Cleanup", "AI Training Data Check", "Face-Search Inversion Scan", "Dark-Web Footprint", "AI Threat Vector Review", "Cross-Vector Overlap Validation", "Report Generation", "Final Audit Seal", "Done"],
  );
  assert.deepEqual(FINSEC_STEPS.map((s) => s.index), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  const localIds = new Set(FINSEC_STEPS.filter((s) => s.mode === "local").map((s) => s.id));
  assert.deepEqual(
    [...localIds].sort(),
    ["ai-threat", "ai-training", "cache-wipe", "discovery", "done", "overlap", "pii-sweep", "redaction", "report", "seal"].sort(),
  );
});

test("runs exactly 15 steps in order; onStep 15 times monotonically to 100", async () => {
  const percents: number[] = [];
  const seenIds: string[] = [];
  const report = await runFinssecSweep({}, {
    onStep: (result, progress) => {
      percents.push(progress.percent);
      seenIds.push(result.stepId);
      assert.equal(progress.total, 15);
    },
  });
  assert.equal(report.steps.length, 15);
  assert.equal(percents.length, 15);
  assert.equal(percents[percents.length - 1], 100);
  for (let i = 1; i < percents.length; i += 1) assert.ok(percents[i] > percents[i - 1], `percent must increase: ${percents[i - 1]} -> ${percents[i]}`);
  assert.deepEqual(seenIds, FINSEC_STEPS.map((s) => s.id));
  assert.deepEqual(report.steps.map((s) => s.index), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
});

test("toolchain steps are skipped with no findings and a truthful summary", async () => {
  const report = await runFinssecSweep({});
  for (const id of ["broker-audit", "sanctions-pep", "browser-cleanup", "face-search", "dark-web"]) {
    const step = report.steps.find((s) => s.stepId === id)!;
    assert.equal(step.status, "skipped", id);
    assert.equal(step.mode, "toolchain", id);
    assert.deepEqual(step.findingIds, [], id);
    assert.match(step.summary, /not installed/i, id);
  }
});

test("seeded PII in an entity produces a pii-sweep finding", async () => {
  const report = await runFinssecSweep({
    entities: [{ id: "e1", name: "Jane Citizen", contact: "jane.citizen@example.com.au", mobile: "0412345678" }],
  });
  const pii = report.findings.filter((f) => f.stepId === "pii-sweep");
  assert.ok(pii.length >= 1, "expected at least one pii-sweep finding");
  assert.ok(pii.some((f) => f.severity === "high"));
  // The local sweep must not echo raw PII values into findings.
  const joined = pii.map((f) => `${f.title} ${f.detail}`).join(" ");
  assert.ok(!joined.includes("jane.citizen@example.com.au"));
  assert.ok(!joined.includes("0412345678"));
});

test("seeded localStorage token key produces a high ai-training finding without leaking the value", async () => {
  const secret = "super-secret-value-12345";
  const report = await runFinssecSweep({
    localStorage: { api_token: secret, app_cache_draft: "x" },
  });
  const finding = report.findings.find((f) => f.stepId === "ai-training" && f.severity === "high");
  assert.ok(finding, "expected a high severity ai-training finding");
  assert.ok(!finding!.detail.includes(secret), "detail must not contain the secret value");
  assert.ok(!finding!.title.includes(secret));
  assert.match(finding!.detail, /api_token/);
});

test("exposureScore is an integer in 0..100 and band is valid", async () => {
  const report = await runFinssecSweep({});
  assert.ok(Number.isInteger(report.exposureScore));
  assert.ok(report.exposureScore >= 0 && report.exposureScore <= 100);
  assert.ok(["minimal", "guarded", "elevated", "critical"].includes(report.riskBand));
});

test("deterministic for identical input when now is injected", async () => {
  const input = {
    entities: [{ id: "e1", email: "a@b.com.au", notes: "call 0412345678" }],
    documents: [{ id: "d1", title: "Memo", content: "Contact a@b.com.au" }],
    localStorage: { ui_cache: "1", session_token: "abc" },
    serviceWorkerPresent: true,
  };
  let tick = 0;
  const base = 1735689600000; // fixed epoch ms
  const now = () => base + (tick++) * 5;
  const a = await runFinssecSweep(input, { now });
  tick = 0;
  const b = await runFinssecSweep(input, { now });

  const stripTimes = (r: typeof a) => ({
    ...r,
    startedAt: "",
    finishedAt: "",
    durationMs: 0,
    steps: r.steps.map((s) => ({ ...s, durationMs: 0 })),
    timeline: r.timeline.map((t) => ({ ...t, at: "" })),
  });
  assert.deepEqual(stripTimes(a), stripTimes(b));
  // With injected fixed-step now, even timestamps/durations should match.
  assert.deepEqual(a, b);
});

test("empty input: sweep completes, done step summary, no throw", async () => {
  const report = await runFinssecSweep({});
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.steps[14].stepId, "done");
  assert.equal(report.steps[14].summary, "Sweep complete");
});

test("malformed inputs never throw", async () => {
  const weird = {
    entities: null as any,
    assets: "nope" as any,
    documents: [null, 42, "text", { content: 123 }],
    watchlist: undefined as any,
    localStorage: null as any,
  };
  const report = await runFinssecSweep(weird);
  assert.equal(report.steps.length, 15);
});
