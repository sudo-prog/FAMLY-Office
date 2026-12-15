import { FINSEC_STEPS } from "./steps";
import { collectFieldValues, detectPii } from "./pii";
import type { PiiHit } from "./pii";
import { computeCompoundOverlaps, computeExposureScore, computeHeatmap, computeTimeline } from "./score";
import { buildToolState, FINSEC_TOOL_REGISTRY } from "./registry";
import type {
  FinssecFinding,
  FinssecReport,
  FinssecSeverity,
  FinssecStepDef,
  FinssecStepResult,
  FinssecSweepInput,
  FinssecSweepOptions,
} from "./types";

const TOOLCHAIN_SUMMARIES: Record<string, string> = {
  "broker-audit":
    "Requires the data-broker/OSINT toolchain; not installed in this environment — no external lookup was performed.",
  "sanctions-pep":
    "Requires sanctions/PEP list feeds via an external toolchain; not installed in this environment — no external lookup was performed.",
  "browser-cleanup":
    "Requires the browser/email cleanup toolchain; not installed in this environment — no external cleanup was performed.",
  "face-search":
    "Requires the face-search toolchain; not installed in this environment — no external lookup was performed.",
  "dark-web":
    "Requires the Tor/OSINT toolchain; not installed in this environment — no external lookup was performed.",
};

const AI_THREAT_VECTORS = new Set(["identity", "ai-data", "biometric", "darkweb", "ai-threat"]);
const AI_FIELD_RE = /notes|content|description|aiSummary|summary|memo/i;
const SECRET_KEY_RE = /key|token|secret/i;
const CACHE_KEY_RE = /cache|tmp|scratch|draft/i;

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function docLabel(doc: any, fallbackIndex: number): string {
  if (doc && typeof doc === "object") {
    const name = doc.title ?? doc.name ?? doc.id;
    if (typeof name === "string" && name.trim()) return name;
  }
  return `document[${fallbackIndex}]`;
}

function severityForPiiKind(kind: PiiHit["kind"]): FinssecSeverity {
  switch (kind) {
    case "email":
    case "phone":
    case "iban":
      return "high";
    case "address":
      return "medium";
    case "username":
      return "low";
    default:
      return "info";
  }
}

// ---------------------------------------------------------------------------
// Per-step local checks. Each returns { summary, findings } and never throws
// for bad input shapes — non-object/non-array inputs are skipped gracefully.
// ---------------------------------------------------------------------------

function stepDiscovery(input: FinssecSweepInput): { summary: string; findings: FinssecFinding[] } {
  const findings: FinssecFinding[] = [];
  const entities = asArray(input.entities);
  const assets = asArray(input.assets);
  const transactions = asArray(input.transactions);
  const documents = asArray(input.documents);
  const watchlist = asArray(input.watchlist);
  const notifications = asArray(input.notifications);
  const storageKeys = input.localStorage && typeof input.localStorage === "object" ? Object.keys(input.localStorage) : [];

  if (storageKeys.length > 0) {
    findings.push({
      id: "discovery:browser-storage",
      stepId: "discovery",
      severity: "low",
      vector: "surface",
      title: "Browser storage holds application data",
      detail: `${storageKeys.length} localStorage key(s) present in this origin; stored data persists in the browser profile until cleared.`,
      remediation: "Review stored keys and clear anything that is not required; never store secrets in localStorage.",
    });
  }
  if (input.serviceWorkerPresent) {
    findings.push({
      id: "discovery:service-worker",
      stepId: "discovery",
      severity: "low",
      vector: "surface",
      title: "Service worker may cache application responses",
      detail:
        "A service worker is present; cached responses and offline stores can retain application data on this device.",
      remediation: "Audit service-worker caches and purge entries containing sensitive records.",
    });
  }

  const summary =
    `Inventoried ${entities.length} entit${entities.length === 1 ? "y" : "ies"}, ${assets.length} asset(s), ` +
    `${transactions.length} transaction(s), ${documents.length} document(s), ${watchlist.length} watchlist entr${watchlist.length === 1 ? "y" : "ies"}, ` +
    `${notifications.length} notification(s); ${storageKeys.length} localStorage key(s); service worker ${input.serviceWorkerPresent ? "present" : "absent"}.`;
  return { summary, findings };
}

function stepPiiSweep(input: FinssecSweepInput): { summary: string; findings: FinssecFinding[] } {
  const findings: FinssecFinding[] = [];
  const sources: { name: string; data: unknown }[] = [
    { name: "entities", data: input.entities },
    { name: "documents", data: input.documents },
    { name: "watchlist", data: input.watchlist },
    { name: "notifications", data: input.notifications },
  ];

  const kindCounts = new Map<PiiHit["kind"], number>();
  const kindPaths = new Map<PiiHit["kind"], string[]>();
  let totalHits = 0;

  for (const source of sources) {
    if (!Array.isArray(source.data) && (source.data === null || typeof source.data !== "object")) continue;
    for (const { path, value } of collectFieldValues(source.data, source.name)) {
      for (const hit of detectPii(value)) {
        totalHits += 1;
        kindCounts.set(hit.kind, (kindCounts.get(hit.kind) ?? 0) + 1);
        const paths = kindPaths.get(hit.kind) ?? [];
        if (paths.length < 3) paths.push(path);
        kindPaths.set(hit.kind, paths);
      }
    }
  }

  const titles: Record<PiiHit["kind"], string> = {
    email: "Email addresses stored in application records",
    phone: "Phone numbers stored in application records",
    iban: "IBAN-like identifiers stored in application records",
    address: "Street addresses stored in application records",
    username: "Usernames/handles stored in application records",
  };

  for (const kind of ["email", "phone", "iban", "address", "username"] as PiiHit["kind"][]) {
    const count = kindCounts.get(kind) ?? 0;
    if (count === 0) continue;
    findings.push({
      id: `pii-sweep:${kind}`,
      stepId: "pii-sweep",
      severity: severityForPiiKind(kind),
      vector: "identity",
      title: titles[kind],
      detail:
        `Found ${count} ${kind} value(s) in application records (examples at ${(kindPaths.get(kind) ?? []).join(", ")}). ` +
        `Values are not reproduced here.`,
      remediation: "Minimise stored identifiers; redact or tokenise before export or AI provider use.",
    });
  }

  const summary =
    findings.length === 0
      ? "No email, phone, IBAN, address, or username patterns found in scanned records."
      : `Found ${totalHits} PII value(s) across ${findings.length} kind(s): ${[...kindCounts.keys()].join(", ")}.`;
  return { summary, findings };
}

function stepRedaction(input: FinssecSweepInput): { summary: string; findings: FinssecFinding[] } {
  const findings: FinssecFinding[] = [];
  const documents = asArray(input.documents);
  let flagged = 0;

  documents.forEach((doc: any, idx: number) => {
    if (!doc || typeof doc !== "object") return;
    const parts: string[] = [];
    for (const field of ["notes", "content", "description", "body", "text"]) {
      if (typeof doc[field] === "string") parts.push(doc[field]);
    }
    // Include other string fields as a fallback if no known fields matched.
    if (parts.length === 0) {
      for (const { value } of collectFieldValues(doc)) parts.push(value);
    }
    const kinds = new Set<PiiHit["kind"]>();
    for (const part of parts) for (const hit of detectPii(part)) kinds.add(hit.kind);
    if (kinds.size === 0) return;
    flagged += 1;
    findings.push({
      id: `redaction:doc-${idx}`,
      stepId: "redaction",
      severity: "medium",
      vector: "privacy",
      title: `PII would be redacted in ${docLabel(doc, idx)} (${[...kinds].join(", ")})`,
      detail: `Document contains ${[...kinds].join(", ")} pattern(s) in notes/content; the Presidio redaction pass would redact those spans before sharing or AI use. Document body is not reproduced here.`,
      remediation: "Run the Presidio redaction pass (external toolchain) before sharing or sending this document to AI providers.",
    });
  });

  return {
    summary: flagged === 0 ? "No documents contained PII in notes/content." : `${flagged} document(s) contain PII that would be redacted.`,
    findings,
  };
}

function stepCacheWipe(input: FinssecSweepInput): { summary: string; findings: FinssecFinding[] } {
  const storage = input.localStorage && typeof input.localStorage === "object" ? input.localStorage : {};
  const keys = Object.keys(storage).filter((k) => CACHE_KEY_RE.test(k));
  if (keys.length === 0) {
    return { summary: "No cache/scratch/draft keys found in localStorage.", findings: [] };
  }
  return {
    summary: `${keys.length} cache-like localStorage key(s) enumerated (nothing was deleted).`,
    findings: [
      {
        id: "cache-wipe:keys",
        stepId: "cache-wipe",
        severity: "low",
        vector: "device",
        title: "Cache-like browser storage keys present",
        detail: `${keys.length} key(s) matching cache/tmp/scratch/draft patterns: ${keys.join(", ")}. This step enumerates only — nothing was deleted.`,
        remediation: "Clear cache-like keys on shared devices; ensure drafts do not contain sensitive content.",
      },
    ],
  };
}

function stepAiTraining(input: FinssecSweepInput): { summary: string; findings: FinssecFinding[] } {
  const findings: FinssecFinding[] = [];
  let candidateRecords = 0;

  const scanCollection = (data: unknown): void => {
    for (const record of asArray(data)) {
      if (!record || typeof record !== "object") continue;
      for (const { path } of collectFieldValues(record)) {
        const leaf = path.split(".").pop() ?? "";
        if (AI_FIELD_RE.test(leaf.split("[")[0])) {
          candidateRecords += 1;
          break;
        }
      }
    }
  };
  scanCollection(input.entities);
  scanCollection(input.documents);
  scanCollection(input.transactions);

  findings.push({
    id: "ai-training:candidates",
    stepId: "ai-training",
    severity: "info",
    vector: "ai-data",
    title: "Records with free-text fields that must be redacted before AI use",
    detail: `${candidateRecords} candidate record(s) carry notes/content/description-style fields likely to be sent to LLM providers. Outbound AI requests must use redaction so raw PII is never sent.`,
    remediation: "Route all outbound AI requests through redaction; never send raw notes/content to LLM providers.",
  });

  const storage = input.localStorage && typeof input.localStorage === "object" ? input.localStorage : {};
  const secretKeys = Object.keys(storage).filter((k) => SECRET_KEY_RE.test(k));
  if (secretKeys.length > 0) {
    findings.push({
      id: "ai-training:stored-secrets",
      stepId: "ai-training",
      severity: "high",
      vector: "ai-data",
      title: "Secret-like keys stored in browser localStorage",
      detail: `localStorage contains key(s) named like credentials: ${secretKeys.join(", ")}. Only key names are reported here — values are never read into findings. Secrets in localStorage are accessible to any script on this origin.`,
      remediation: "Move secrets out of localStorage into a secure store; rotate any exposed credential.",
    });
  }

  return { summary: `Counted ${candidateRecords} AI-candidate record(s); ${secretKeys.length} secret-like localStorage key(s).`, findings };
}

function stepAiThreat(findingsSoFar: FinssecFinding[]): { summary: string; findings: FinssecFinding[] } {
  const findings: FinssecFinding[] = [];
  const seenVectors = new Set<string>();
  for (const f of findingsSoFar) {
    if (!AI_THREAT_VECTORS.has(f.vector) || seenVectors.has(f.vector)) continue;
    seenVectors.add(f.vector);
    findings.push({
      id: `ai-threat:${f.vector}`,
      stepId: "ai-threat",
      severity: "medium",
      vector: "ai-threat",
      title: `AI-assisted threat vector: ${f.vector}`,
      detail: `Rule-based review: findings in the "${f.vector}" vector can be weaponised by AI-assisted phishing, correlation, or impersonation at scale.`,
      remediation: `Treat ${f.vector} findings as AI-amplifiable; prioritise elimination and minimise public correlation material.`,
    });
  }
  return {
    summary:
      findings.length === 0
        ? "No findings in AI-amplifiable vectors (identity/ai-data/biometric/darkweb/ai-threat)."
        : `Classified ${findings.length} vector(s) as AI-assisted threat vectors.`,
    findings,
  };
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export async function runFinssecSweep(input: FinssecSweepInput, options?: FinssecSweepOptions): Promise<FinssecReport> {
  const safeInput: FinssecSweepInput = input && typeof input === "object" ? input : {};
  const now = options?.now ?? (() => Date.now());
  const startedMs = now();
  const startedAt = new Date(startedMs).toISOString();

  const findings: FinssecFinding[] = [];
  const steps: FinssecStepResult[] = [];
  const total = FINSEC_STEPS.length;

  const runStep = async (def: FinssecStepDef): Promise<FinssecStepResult> => {
    const stepStart = now();
    let status: FinssecStepResult["status"] = "done";
    let summary = "";
    let stepFindings: FinssecFinding[] = [];

    try {
      if (def.mode === "toolchain") {
        status = "skipped";
        summary = TOOLCHAIN_SUMMARIES[def.id] ?? "Requires an external toolchain; not installed in this environment — no external lookup was performed.";
      } else {
        switch (def.id) {
          case "discovery": {
            const r = stepDiscovery(safeInput);
            summary = r.summary; stepFindings = r.findings; break;
          }
          case "pii-sweep": {
            const r = stepPiiSweep(safeInput);
            summary = r.summary; stepFindings = r.findings; break;
          }
          case "redaction": {
            const r = stepRedaction(safeInput);
            summary = r.summary; stepFindings = r.findings; break;
          }
          case "cache-wipe": {
            const r = stepCacheWipe(safeInput);
            summary = r.summary; stepFindings = r.findings; break;
          }
          case "ai-training": {
            const r = stepAiTraining(safeInput);
            summary = r.summary; stepFindings = r.findings; break;
          }
          case "ai-threat": {
            const r = stepAiThreat(findings);
            summary = r.summary; stepFindings = r.findings; break;
          }
          case "overlap": {
            stepFindings = computeCompoundOverlaps(findings);
            summary = stepFindings.length === 0
              ? "No cross-vector compound overlaps detected."
              : `Detected ${stepFindings.length} cross-vector compound overlap(s).`;
            break;
          }
          case "report": {
            summary = "Report assembled from step results and findings.";
            break;
          }
          case "seal": {
            summary = "Report is ready to seal; sealing is performed separately via signReport by the caller.";
            break;
          }
          case "done": {
            summary = "Sweep complete";
            break;
          }
          default: {
            summary = `${def.label} complete.`;
            break;
          }
        }
      }
    } catch (err) {
      status = "failed";
      summary = `Step failed: ${err instanceof Error ? err.message : String(err)}`;
      stepFindings = [];
    }

    for (const f of stepFindings) findings.push(f);

    const result: FinssecStepResult = {
      stepId: def.id,
      index: def.index,
      label: def.label,
      vector: def.vector,
      mode: def.mode,
      status,
      summary,
      findingIds: stepFindings.map((f) => f.id),
      eliminatedCount: stepFindings.filter((f) => f.eliminated).length,
      durationMs: Math.max(0, now() - stepStart),
    };
    steps.push(result);
    options?.onStep?.(result, { index: def.index, total, percent: Math.round((def.index / total) * 100) });
    return result;
  };

  for (const def of FINSEC_STEPS) {
    if (options?.signal?.aborted) {
      const stepStart = now();
      const result: FinssecStepResult = {
        stepId: def.id,
        index: def.index,
        label: def.label,
        vector: def.vector,
        mode: def.mode,
        status: def.mode === "toolchain" ? "skipped" : "failed",
        summary: def.mode === "toolchain"
          ? (TOOLCHAIN_SUMMARIES[def.id] ?? "Requires an external toolchain; not installed in this environment — no external lookup was performed.")
          : "Aborted by caller signal.",
        findingIds: [],
        eliminatedCount: 0,
        durationMs: Math.max(0, now() - stepStart),
      };
      steps.push(result);
      options?.onStep?.(result, { index: def.index, total, percent: Math.round((def.index / total) * 100) });
      continue;
    }
    await runStep(def);
  }

  // Cross-vector overlap findings are appended once here as well? No: the
  // overlap step already created them and they live on that step result.
  // Guard: if the overlap step somehow produced none but compound overlaps
  // exist over the full finding set (e.g. vectors added after step 12 —
  // currently impossible since steps 13-15 add no findings), append them.
  const existingOverlap = findings.filter((f) => f.id.startsWith("overlap:"));
  if (existingOverlap.length === 0) {
    for (const f of computeCompoundOverlaps(findings)) findings.push(f);
  }

  const { score, band } = computeExposureScore(findings);
  const heatmap = computeHeatmap(findings);
  const timeline = computeTimeline(steps, findings, startedAt);
  const toolchain = buildToolState(FINSEC_TOOL_REGISTRY);

  const finishedMs = now();
  return {
    schemaVersion: 1,
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    durationMs: Math.max(0, finishedMs - startedMs),
    exposureScore: score,
    riskBand: band,
    steps,
    findings,
    heatmap,
    timeline,
    toolchain,
  };
}
