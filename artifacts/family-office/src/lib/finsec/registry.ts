import type { FinssecToolDef, FinssecToolState } from "./types";

export const FINSEC_TOOL_REGISTRY: FinssecToolDef[] = [
  {
    id: "vanish",
    name: "Vanish",
    repo: "https://github.com/RAMB0XIE/vanish.git",
    phase: 3,
    purpose: "Data broker removal and identity exposure remediation.",
  },
  {
    id: "spectral",
    name: "Spectral Privacy",
    repo: "https://github.com/InfiniteInsight/Spectral-Privacy.git",
    phase: 3,
    purpose: "Privacy footprint scanning across expose vectors.",
  },
  {
    id: "presidio",
    name: "Presidio",
    repo: "https://github.com/microsoft/presidio.git",
    phase: 5,
    purpose: "External PII detection and redaction pass for documents.",
  },
  {
    id: "fincrimeradar",
    name: "FinCrimeRadar",
    repo: "https://github.com/RAMB0XIE/fincrimeradar.git",
    phase: 4,
    purpose: "Sanctions and PEP screening against financial crime lists.",
  },
  {
    id: "sherlock",
    name: "Sherlock",
    repo: "https://github.com/sherlock-project/sherlock.git",
    phase: 2,
    purpose: "Username sweep across public platforms.",
  },
  {
    id: "clearfront",
    name: "ClearFront",
    repo: "https://github.com/RAMB0XIE/clearfront.git",
    phase: 7,
    purpose: "Browser and email footprint cleanup tooling.",
  },
];

export function buildToolState(tools: FinssecToolDef[], installedIds: string[] = []): FinssecToolState[] {
  const installed = new Set(installedIds ?? []);
  return (tools ?? []).map((tool) => ({
    tool,
    status: installed.has(tool.id) ? "installed" : "declared",
  }));
}

const TOOL_REPO_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.\-]+)\/([A-Za-z0-9_.\-]+?)(?:\.git)?\/?$/;

/**
 * True only for https://github.com/<owner>/<repo>[.git] with allowed chars
 * in owner/repo, no other hosts, and no path traversal segments.
 */
export function isValidToolRepo(url: string): boolean {
  if (typeof url !== "string") return false;
  if (url.includes("..") || url.includes("\\")) return false;
  const m = TOOL_REPO_RE.exec(url.trim());
  if (!m) return false;
  const owner = m[1];
  const repo = m[2];
  if (!owner || !repo) return false;
  if (owner === "." || repo === "." || owner.startsWith(".") || repo.startsWith(".")) return false;
  return true;
}

export function mergeToolRegistry(base: FinssecToolDef[], extra: FinssecToolDef[]): FinssecToolDef[] {
  const byId = new Map<string, FinssecToolDef>();
  for (const t of base ?? []) byId.set(t.id, t);
  for (const t of extra ?? []) byId.set(t.id, t); // extra wins
  return [...byId.values()];
}
