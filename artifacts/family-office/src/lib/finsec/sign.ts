import type { FinssecReport, FinssecSeal } from "./types";

// ---------------------------------------------------------------------------
// Pure-TypeScript SHA-256 (sync, dependency-free).
// Required because the Node 18 + tsx test runner sandboxes globalThis.crypto
// away (globalThis.crypto is undefined under the test runner even though it
// exists in plain Node and in browsers). A pure implementation is
// deterministic everywhere and needs no Node builtins, so the same code
// runs unchanged in the browser.
// ---------------------------------------------------------------------------
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

function sha256Bytes(data: Uint8Array): Uint8Array {
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLenHi = Math.floor(data.length / 0x20000000);
  const bitLenLo = (data.length << 3) >>> 0;
  const paddedLen = (((data.length + 8) >> 6) + 1) << 6;
  const msg = new Uint8Array(paddedLen);
  msg.set(data);
  msg[data.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 8, bitLenHi >>> 0);
  view.setUint32(paddedLen - 4, bitLenLo);

  const w = new Uint32Array(64);
  for (let block = 0; block < paddedLen; block += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0; H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, H[i]);
  return out;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

function hmacSha256Bytes(keyBytes: Uint8Array, msgBytes: Uint8Array): Uint8Array {
  let key = keyBytes;
  if (key.length > 64) key = sha256Bytes(key);
  const padded = new Uint8Array(64);
  padded.set(key);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    ipad[i] = padded[i] ^ 0x36;
    opad[i] = padded[i] ^ 0x5c;
  }
  const inner = sha256Bytes(concatBytes(ipad, msgBytes));
  return sha256Bytes(concatBytes(opad, inner));
}

function pbkdf2Sha256(password: Uint8Array, salt: Uint8Array, iterations: number, dkLen: number): Uint8Array {
  const hLen = 32;
  const blocks = Math.ceil(dkLen / hLen);
  const out = new Uint8Array(blocks * hLen);
  for (let block = 1; block <= blocks; block += 1) {
    const blockIndex = new Uint8Array(4);
    new DataView(blockIndex.buffer).setUint32(0, block);
    let u = hmacSha256Bytes(password, concatBytes(salt, blockIndex));
    const t = new Uint8Array(u);
    for (let i = 1; i < iterations; i += 1) {
      u = hmacSha256Bytes(password, u);
      for (let j = 0; j < hLen; j += 1) t[j] ^= u[j];
    }
    out.set(t, (block - 1) * hLen);
  }
  return out.slice(0, dkLen);
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = String(hex).replace(/[^0-9a-fA-F]/g, "");
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function subtleCrypto(): SubtleCrypto | undefined {
  try {
    return (globalThis as any).crypto?.subtle as SubtleCrypto | undefined;
  } catch {
    return undefined;
  }
}

/**
 * Stable JSON of a report with `seal` omitted and all object keys sorted,
 * so the canonical form is independent of key insertion order.
 */
export function canonicalizeReport(report: FinssecReport): string {
  const { seal: _seal, ...rest } = report as FinssecReport & { seal?: unknown };
  return stableStringify(rest);
}

/**
 * SHA-256 hex digest of UTF-8 text. Uses WebCrypto when available and falls
 * back to the bundled pure-TypeScript implementation otherwise (the Node 18
 * + tsx test runner removes globalThis.crypto). Never throws for a missing
 * subtle API — the fallback is a real SHA-256, not a degradation.
 */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const subtle = subtleCrypto();
  if (subtle?.digest) {
    const digest = await subtle.digest("SHA-256", bytes);
    return bytesToHex(new Uint8Array(digest));
  }
  return bytesToHex(sha256Bytes(bytes));
}

/**
 * HMAC-SHA256 hex via globalThis.crypto.subtle when available, with the
 * bundled pure-TypeScript HMAC-SHA256 as fallback (see sha256Hex note).
 */
export async function hmacSign(text: string, secret: string): Promise<string> {
  const subtle = subtleCrypto();
  if (subtle?.importKey && subtle?.sign) {
    const key = await subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await subtle.sign("HMAC", key, new TextEncoder().encode(text));
    return bytesToHex(new Uint8Array(sig));
  }
  return bytesToHex(hmacSha256Bytes(new TextEncoder().encode(secret), new TextEncoder().encode(text)));
}

export async function signReport(report: FinssecReport, secret: string, keyId: string): Promise<FinssecSeal> {
  const canonical = canonicalizeReport(report);
  const payloadHash = await sha256Hex(canonical);
  const signature = await hmacSign(payloadHash, secret);
  return {
    algorithm: "HMAC-SHA256",
    keyId,
    payloadHash,
    signature,
    signedAt: new Date().toISOString(),
  };
}

export async function verifyReportSeal(report: FinssecReport, secret: string): Promise<boolean> {
  const seal = report.seal;
  if (!seal) return false;
  const canonical = canonicalizeReport(report);
  const payloadHash = await sha256Hex(canonical);
  if (payloadHash !== seal.payloadHash) return false;
  const expected = await hmacSign(payloadHash, secret);
  if (expected.length !== seal.signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ seal.signature.charCodeAt(i);
  return diff === 0;
}

/**
 * PBKDF2-SHA256 key derivation, 600_000 iterations, 32-byte (256-bit) hex
 * output. Uses WebCrypto when available; otherwise the bundled pure
 * PBKDF2-HMAC-SHA256 (equivalent output, slower). `saltHex` is hex-encoded.
 */
export async function deriveSealKey(passphrase: string, saltHex: string): Promise<string> {
  const salt = hexToBytes(saltHex);
  const subtle = subtleCrypto();
  if (subtle?.importKey && subtle?.deriveBits) {
    const baseKey = await subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveBits"]);
    const bits = await subtle.deriveBits(
      { name: "PBKDF2", salt: salt as BufferSource, iterations: 600000, hash: "SHA-256" },
      baseKey,
      256,
    );
    return bytesToHex(new Uint8Array(bits));
  }
  return bytesToHex(pbkdf2Sha256(new TextEncoder().encode(passphrase), salt, 600000, 32));
}
