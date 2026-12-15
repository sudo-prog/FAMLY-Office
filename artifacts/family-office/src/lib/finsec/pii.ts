export interface PiiHit {
  kind: "email" | "phone" | "username" | "iban" | "address";
  value: string;
}

const EMAIL_RE = /[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/gi;
// AU mobile: 04xxxxxxxx, 04xx with separators, or international +61 4...
const PHONE_RE = /(?:\+61[\s\-]?4\d{2}[\s\-]?\d{3}[\s\-]?\d{3}|(?<![\dA-Za-z])0?4\d{2}[\s\-]?\d{3}[\s\-]?\d{3}(?![\dA-Za-z])|(?<![\dA-Za-z])04\d{8}(?![\dA-Za-z]))/g;
// Generic IBAN shape: 2-letter country + 2 check digits + alphanumerics
// (AU-format values included, e.g. "AU12 3456 ..." style identifiers).
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,6}(?:[ ]?[A-Z0-9]{1,3})?\b/g;
const ADDRESS_RE = /\b\d{1,6}\s+[A-Za-z0-9'’\-]+(?:\s+[A-Za-z0-9'’\-]+){0,4}?\s+(?:Street|St|Road|Rd|Avenue|Ave|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Place|Pl|Highway|Hwy|Parade|Terrace|Crescent|Cres|Way|Close|Cl)\b\.?/gi;
const HANDLE_RE = /(^|\s)@([A-Za-z0-9_]{2,30})(?![A-Za-z0-9_])/g;
const USERNAME_FIELD_RE = /(?:username|user_name|handle)\s*[:=]\s*['"]?([A-Za-z0-9_.\-]{2,64})['"]?/gi;

function pushHits(hits: PiiHit[], seen: Set<string>, kind: PiiHit["kind"], values: Iterable<string>): void {
  for (const raw of values) {
    const value = String(raw).trim();
    if (!value) continue;
    const key = `${kind}:${value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ kind, value });
  }
}

function* matchGroups(text: string, re: RegExp, groupIndex = 0): Generator<string> {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    yield m[groupIndex] ?? m[0];
    if (re.lastIndex === m.index) re.lastIndex += 1;
  }
}

/**
 * Detect common PII patterns in free text with real regexes.
 * Returns de-duplicated hits in a stable order: email, phone, iban, address, username.
 * This is a local heuristic pass only — it never performs external lookups.
 */
export function detectPii(text: string): PiiHit[] {
  if (typeof text !== "string" || text.length === 0) return [];
  const hits: PiiHit[] = [];
  const seen = new Set<string>();

  pushHits(hits, seen, "email", matchGroups(text, EMAIL_RE));
  pushHits(hits, seen, "phone", matchGroups(text, PHONE_RE));
  pushHits(hits, seen, "iban", matchGroups(text, IBAN_RE));
  pushHits(hits, seen, "address", matchGroups(text, ADDRESS_RE));
  pushHits(hits, seen, "username", matchGroups(text, HANDLE_RE, 2));
  pushHits(hits, seen, "username", matchGroups(text, USERNAME_FIELD_RE, 1));

  return hits;
}

const MAX_DEPTH = 8;
const MAX_VALUES = 5000;

/**
 * Walk plain objects/arrays and collect string leaves as { path, value }.
 * Caps depth at 8 and total values at 5000; guards cycles with a WeakSet.
 * Paths use dot notation for keys and [i] for array indices.
 */
export function collectFieldValues(obj: unknown, path = ""): { path: string; value: string }[] {
  const out: { path: string; value: string }[] = [];
  const seen = new WeakSet<object>();

  const walk = (node: unknown, currentPath: string, depth: number): void => {
    if (out.length >= MAX_VALUES) return;
    if (typeof node === "string") {
      out.push({ path: currentPath, value: node });
      return;
    }
    if (node === null || typeof node !== "object") return;
    if (depth >= MAX_DEPTH) return;
    if (seen.has(node as object)) return;
    seen.add(node as object);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        if (out.length >= MAX_VALUES) return;
        walk(node[i], `${currentPath}[${i}]`, depth + 1);
      }
      return;
    }
    for (const key of Object.keys(node as Record<string, unknown>)) {
      if (out.length >= MAX_VALUES) return;
      const childPath = currentPath ? `${currentPath}.${key}` : key;
      walk((node as Record<string, unknown>)[key], childPath, depth + 1);
    }
  };

  walk(obj, path, 0);
  return out;
}
