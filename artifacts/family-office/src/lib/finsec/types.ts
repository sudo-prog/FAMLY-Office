export type FinssecSeverity = "critical" | "high" | "medium" | "low" | "info";
export type FinssecStepMode = "local" | "toolchain";
export type FinssecStepStatus = "done" | "skipped" | "failed";

export interface FinssecFinding {
  id: string;
  stepId: string;
  severity: FinssecSeverity;
  vector: string;
  title: string;
  detail: string;
  remediation?: string;
  eliminated?: boolean;
}

export interface FinssecStepDef {
  id: string;
  index: number;
  label: string;
  vector: string;
  mode: FinssecStepMode;
  description: string;
}

export interface FinssecStepResult {
  stepId: string;
  index: number;
  label: string;
  vector: string;
  mode: FinssecStepMode;
  status: FinssecStepStatus;
  summary: string;
  findingIds: string[];
  eliminatedCount: number;
  durationMs: number;
}

export interface FinssecHeatmapCell {
  vector: string;
  score: number;
  findingCount: number;
}

export interface FinssecTimelinePoint {
  stepId: string;
  label: string;
  at: string;
  scoreAfter: number;
  eliminatedCount: number;
}

export interface FinssecSeal {
  algorithm: "HMAC-SHA256";
  keyId: string;
  payloadHash: string;
  signature: string;
  signedAt: string;
}

export interface FinssecToolDef {
  id: string;
  name: string;
  repo: string;
  phase: number;
  purpose: string;
}

export interface FinssecToolState {
  tool: FinssecToolDef;
  status: "declared" | "installed" | "missing";
}

export interface FinssecReport {
  schemaVersion: 1;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  exposureScore: number;
  riskBand: "minimal" | "guarded" | "elevated" | "critical";
  steps: FinssecStepResult[];
  findings: FinssecFinding[];
  heatmap: FinssecHeatmapCell[];
  timeline: FinssecTimelinePoint[];
  toolchain: FinssecToolState[];
  seal?: FinssecSeal;
}

export interface FinssecSweepInput {
  entities?: any[];
  assets?: any[];
  transactions?: any[];
  documents?: any[];
  watchlist?: any[];
  notifications?: any[];
  settings?: Record<string, unknown>;
  localStorage?: Record<string, string>;
  serviceWorkerPresent?: boolean;
}

export interface FinssecSweepOptions {
  now?: () => number;
  onStep?: (result: FinssecStepResult, progress: { index: number; total: number; percent: number }) => void;
  signal?: { aborted: boolean };
}

export interface FinssecStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
