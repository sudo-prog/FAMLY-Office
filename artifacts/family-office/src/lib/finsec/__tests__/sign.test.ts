import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, pbkdf2Sync } from "node:crypto";
import { canonicalizeReport, sha256Hex, hmacSign, signReport, verifyReportSeal, deriveSealKey } from "../sign";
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

// ---------------------------------------------------------------------------
// Crypto-path parity.
//
// sign.ts ships a bundled pure-TypeScript SHA-256 / HMAC / PBKDF2 so the seal
// works where WebCrypto is unavailable (the Node 18 + tsx test runner removes
// globalThis.crypto entirely). Browsers take the WebCrypto path instead.
//
// Without an explicit parity test, the WebCrypto path has NO coverage in this
// repo, because the test runner always lands on the fallback branch. A
// regression in either branch could ship silently. These tests pin BOTH paths
// to Node's reference crypto implementation and assert they agree.
// ---------------------------------------------------------------------------

/** Force the bundled pure-TypeScript branch by removing WebCrypto for a call. */
async function withoutWebCrypto<T>(fn: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true, writable: true });
  try {
    return await fn();
  } finally {
    if (original) Object.defineProperty(globalThis, "crypto", original);
    else delete (globalThis as { crypto?: unknown }).crypto;
  }
}

// Lengths around the SHA-256 block (64) and padding (55/56) boundaries, where
// a padding bug would show up.
const CRYPTO_SAMPLES = ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(65), "a".repeat(1000), "héllo 🌍 日本語"];
const CRYPTO_KEYS = ["", "k", "short-key", "x".repeat(64), "y".repeat(65), "z".repeat(200)];

test("bundled pure-TS SHA-256 matches Node's reference implementation", async () => {
  for (const sample of CRYPTO_SAMPLES) {
    const expected = createHash("sha256").update(sample, "utf8").digest("hex");
    assert.equal(await withoutWebCrypto(() => sha256Hex(sample)), expected, `sha256 mismatch for length ${sample.length}`);
  }
});

test("bundled pure-TS HMAC-SHA256 matches Node's reference implementation", async () => {
  for (const sample of CRYPTO_SAMPLES.slice(0, 6)) {
    for (const key of CRYPTO_KEYS) {
      const expected = createHmac("sha256", key).update(sample, "utf8").digest("hex");
      assert.equal(await withoutWebCrypto(() => hmacSign(sample, key)), expected, `hmac mismatch for key length ${key.length}`);
    }
  }
});

test("bundled pure-TS PBKDF2 matches Node's reference implementation at 600000 iterations", async () => {
  const saltHex = "00112233445566778899aabbccddeeff";
  const salt = new Uint8Array(saltHex.match(/.{2}/g)!.map((b) => parseInt(b, 16)));
  const expected = pbkdf2Sync("correct horse battery staple", salt, 600000, 32, "sha256").toString("hex");
  assert.equal(await withoutWebCrypto(() => deriveSealKey("correct horse battery staple", saltHex)), expected);
});

test("WebCrypto path and bundled fallback produce identical digests", async () => {
  for (const sample of CRYPTO_SAMPLES) {
    const viaSubtle = await sha256Hex(sample);
    const viaFallback = await withoutWebCrypto(() => sha256Hex(sample));
    assert.equal(viaFallback, viaSubtle, `path divergence for length ${sample.length}`);
  }
  for (const key of CRYPTO_KEYS) {
    const viaSubtle = await hmacSign("cross-path", key);
    const viaFallback = await withoutWebCrypto(() => hmacSign("cross-path", key));
    assert.equal(viaFallback, viaSubtle, `path divergence for key length ${key.length}`);
  }
});

test("a seal produced on one crypto path verifies on the other", async () => {
  const report = minimalReport({
    findings: [{ id: "f1", stepId: "pii-sweep", severity: "high", vector: "identity", title: "Original", detail: "D" }],
  });
  const seal = await withoutWebCrypto(() => signReport(report, "cross-path-secret", "k-cross"));
  const sealed: FinssecReport = { ...report, seal };
  assert.equal(await verifyReportSeal(sealed, "cross-path-secret"), true);
});
