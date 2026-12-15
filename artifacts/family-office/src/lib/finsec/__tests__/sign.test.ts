import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalizeReport, sha256Hex, hmacSign, signReport, verifyReportSeal } from "../sign";
import type { FinssecReport } from "../types";
import { runFinssecSweep } from "../engine";

function minimalReport(overrides: Partial<FinssecReport> = {}): FinssecReport {
  return {
    schemaVersion: 1,
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: "2026-01-01T00:00:01.000Z",
    durationMs: 1000,
    exposureScore: 0,
    riskBand: "minimal",
    steps: [],
    findings: [],
    heatmap: [],
    timeline: [],
    toolchain: [],
    ...overrides,
  };
}

test("sha256Hex matches the known digest of \"abc\"", async () => {
  assert.equal(
    await sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("canonicalizeReport is stable under key reordering and omits seal", () => {
  const a = minimalReport({
    findings: [{ id: "f1", stepId: "pii-sweep", severity: "high", vector: "identity", title: "T", detail: "D" }],
  });
  // Same content, different key insertion order.
  const b = JSON.parse(
    `{"toolchain":[],"timeline":[],"heatmap":[],"findings":[{"detail":"D","title":"T","vector":"identity","severity":"high","stepId":"pii-sweep","id":"f1"}],"steps":[],"riskBand":"minimal","exposureScore":0,"durationMs":1000,"finishedAt":"2026-01-01T00:00:01.000Z","startedAt":"2026-01-01T00:00:00.000Z","schemaVersion":1}`,
  ) as FinssecReport;
  assert.equal(canonicalizeReport(a), canonicalizeReport(b));

  const withSeal: FinssecReport = {
    ...minimalReport(),
    seal: { algorithm: "HMAC-SHA256", keyId: "k1", payloadHash: "00", signature: "11", signedAt: "2026-01-01T00:00:00.000Z" },
  };
  assert.ok(!canonicalizeReport(withSeal).includes("payloadHash"));
  assert.ok(!canonicalizeReport(withSeal).includes('"seal"'));
});

test("hmacSign produces 64-char hex", async () => {
  const sig = await hmacSign("hello", "secret-key");
  assert.equal(sig.length, 64);
  assert.match(sig, /^[0-9a-f]{64}$/);
  assert.equal(sig, await hmacSign("hello", "secret-key"));
});

test("signReport then verifyReportSeal returns true", async () => {
  const report = minimalReport({
    findings: [{ id: "f1", stepId: "pii-sweep", severity: "high", vector: "identity", title: "Original", detail: "D" }],
  });
  const seal = await signReport(report, "top-secret", "key-2026-01");
  assert.equal(seal.algorithm, "HMAC-SHA256");
  assert.equal(seal.keyId, "key-2026-01");
  assert.equal(seal.payloadHash.length, 64);
  assert.equal(seal.signature.length, 64);
  const sealed: FinssecReport = { ...report, seal };
  assert.equal(await verifyReportSeal(sealed, "top-secret"), true);
  assert.equal(await verifyReportSeal(sealed, "wrong-secret"), false);
});

test("flipping a finding title makes verifyReportSeal return false", async () => {
  const report = minimalReport({
    findings: [{ id: "f1", stepId: "pii-sweep", severity: "high", vector: "identity", title: "Original", detail: "D" }],
  });
  const seal = await signReport(report, "top-secret", "key-1");
  const tampered: FinssecReport = {
    ...report,
    findings: [{ ...report.findings[0], title: "Tampered" }],
    seal,
  };
  assert.equal(await verifyReportSeal(tampered, "top-secret"), false);
});

test("report without a seal fails verification", async () => {
  assert.equal(await verifyReportSeal(minimalReport(), "secret"), false);
});

test("end-to-end: engine report can be sealed and verified", async () => {
  const report = await runFinssecSweep({ entities: [{ email: "x@y.com.au" }] });
  const seal = await signReport(report, "s3cret", "k-e2e");
  const sealed: FinssecReport = { ...report, seal };
  assert.equal(await verifyReportSeal(sealed, "s3cret"), true);
});
