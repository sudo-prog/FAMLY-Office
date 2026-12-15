import { test } from "node:test";
import assert from "node:assert/strict";
import { computeExposureScore, computeHeatmap, computeCompoundOverlaps, computeTimeline, bandForScore } from "../score";
import type { FinssecFinding, FinssecStepResult } from "../types";

function finding(partial: Partial<FinssecFinding> & Pick<FinssecFinding, "severity">): FinssecFinding {
  return {
    id: partial.id ?? `f-${Math.random().toString(36).slice(2, 8)}${Date.now()}`,
    stepId: partial.stepId ?? "test",
    severity: partial.severity,
    vector: partial.vector ?? "identity",
    title: partial.title ?? "t",
    detail: partial.detail ?? "d",
    eliminated: partial.eliminated,
  };
}

function findingsOfWeight(totalTarget: number): FinssecFinding[] {
  // Build findings summing (pre-cap) to totalTarget. Exact decompositions
  // (weights 25/12/5/2): 0=[], 14=12+2, 15=5+5+5, 39=25+12+2,
  // 40=25+12+2+1? no -> 25+5+5+5, 69=25+25+12+5+2, 70=25+25+12+5+2+... use
  // tables below; the greedy loop is only a fallback for other values.
  const table: Record<number, FinssecFinding["severity"][]> = {
    0: [],
    14: ["high", "low"],
    15: ["medium", "medium", "medium"],
    39: ["critical", "high", "low"],
    40: ["critical", "medium", "medium", "medium"],
    69: ["critical", "critical", "high", "medium", "low"],
    70: ["critical", "critical", "high", "medium", "low", "info", "info"], // placeholder replaced below
  };
  // 70 = 25+25+12+5+2+... = 69+1 impossible; use 25+25+12+5+2+2-1 no. Use
  // 25+12+12+12+5+2+2 = 70.
  table[70] = ["critical", "high", "high", "high", "medium", "low", "low"];
  table[100] = ["critical", "critical", "critical", "critical"];
  const sevs = table[totalTarget];
  if (sevs) return sevs.map((severity, i) => finding({ id: `w-${i}`, severity }));
  const out: FinssecFinding[] = [];
  let remaining = totalTarget;
  const weights: [FinssecFinding["severity"], number][] = [
    ["critical", 25],
    ["high", 12],
    ["medium", 5],
    ["low", 2],
  ];
  let n = 0;
  for (const [sev, w] of weights) {
    while (remaining >= w) {
      out.push(finding({ id: `w-${n++}`, severity: sev }));
      remaining -= w;
    }
  }
  return out;
}

test("severity weights: critical 25, high 12, medium 5, low 2, info 0", () => {
  assert.equal(computeExposureScore([finding({ severity: "critical" })]).score, 25);
  assert.equal(computeExposureScore([finding({ severity: "high" })]).score, 12);
  assert.equal(computeExposureScore([finding({ severity: "medium" })]).score, 5);
  assert.equal(computeExposureScore([finding({ severity: "low" })]).score, 2);
  assert.equal(computeExposureScore([finding({ severity: "info" })]).score, 0);
  const { breakdown } = computeExposureScore([
    finding({ severity: "critical" }),
    finding({ severity: "high" }),
    finding({ severity: "medium" }),
  ]);
  assert.deepEqual(breakdown, { critical: 25, high: 12, medium: 5, low: 0, info: 0 });
});

test("band boundaries 0,14,15,39,40,69,70,100", () => {
  const cases: [number, string][] = [
    [0, "minimal"],
    [14, "minimal"],
    [15, "guarded"],
    [39, "guarded"],
    [40, "elevated"],
    [69, "elevated"],
    [70, "critical"],
    [100, "critical"],
  ];
  for (const [score, band] of cases) {
    assert.equal(bandForScore(score), band, `bandForScore(${score})`);
    // 14 = 12+2, 39 = 25+12+2, 69 = 25+25+12+5+2, 100 = 4x25; all reachable.
    assert.equal(computeExposureScore(findingsOfWeight(score)).score, score, `score ${score}`);
    assert.equal(computeExposureScore(findingsOfWeight(score)).band, band, `band ${score}`);
  }
});

test("score caps at 100", () => {
  const many = Array.from({ length: 10 }, (_, i) => finding({ id: `c-${i}`, severity: "critical" }));
  assert.equal(computeExposureScore(many).score, 100);
});

test("eliminated findings contribute 0", () => {
  const r = computeExposureScore([
    finding({ severity: "critical", eliminated: true }),
    finding({ severity: "high", eliminated: false }),
  ]);
  assert.equal(r.score, 12);
  assert.equal(r.breakdown.critical, 0);
});

test("heatmap groups by vector with capped per-vector score and counts", () => {
  const cells = computeHeatmap([
    finding({ id: "a", severity: "high", vector: "identity" }),
    finding({ id: "b", severity: "medium", vector: "identity" }),
    finding({ id: "c", severity: "critical", vector: "financial" }),
    finding({ id: "d", severity: "critical", vector: "financial", eliminated: true }),
  ]);
  const identity = cells.find((c) => c.vector === "identity")!;
  const financial = cells.find((c) => c.vector === "financial")!;
  assert.equal(identity.score, 17);
  assert.equal(identity.findingCount, 2);
  assert.equal(financial.score, 25); // eliminated excluded from score
  assert.equal(financial.findingCount, 2); // but counted in findingCount
});

test("overlap detection across 2 vectors produces medium findings prefixed overlap:", () => {
  const overlaps = computeCompoundOverlaps([
    finding({ id: "a", severity: "high", vector: "identity" }),
    finding({ id: "b", severity: "high", vector: "financial" }),
  ]);
  assert.ok(overlaps.length >= 1);
  assert.ok(overlaps.every((f) => f.id.startsWith("overlap:")));
  assert.ok(overlaps.every((f) => f.severity === "medium"));
  assert.ok(overlaps[0].id.includes("identity"));
  assert.ok(overlaps[0].id.includes("financial"));

  const single = computeCompoundOverlaps([
    finding({ id: "a", severity: "high", vector: "identity" }),
    finding({ id: "b", severity: "high", vector: "identity" }),
  ]);
  assert.deepEqual(single, []);
});

test("timeline length equals steps length and accumulates duration", () => {
  const steps: FinssecStepResult[] = [
    { stepId: "discovery", index: 1, label: "Discovery Scan", vector: "surface", mode: "local", status: "done", summary: "", findingIds: [], eliminatedCount: 0, durationMs: 10 },
    { stepId: "pii-sweep", index: 2, label: "Email/Phone/Username Sweep", vector: "identity", mode: "local", status: "done", summary: "", findingIds: [], eliminatedCount: 0, durationMs: 40 },
  ];
  const findings = [
    finding({ id: "x", stepId: "discovery", severity: "low", vector: "surface" }),
    finding({ id: "y", stepId: "pii-sweep", severity: "high", vector: "identity" }),
  ];
  const startedAt = "2026-01-01T00:00:00.000Z";
  const timeline = computeTimeline(steps, findings, startedAt);
  assert.equal(timeline.length, steps.length);
  assert.equal(timeline[0].scoreAfter, 2);
  assert.equal(timeline[1].scoreAfter, 14);
  assert.equal(timeline[0].at, "2026-01-01T00:00:00.010Z");
  assert.equal(timeline[1].at, "2026-01-01T00:00:00.050Z");
});
