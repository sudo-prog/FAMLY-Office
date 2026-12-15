import type {
  FinssecFinding,
  FinssecHeatmapCell,
  FinssecReport,
  FinssecSeverity,
  FinssecStepResult,
  FinssecTimelinePoint,
} from "./types";

/**
 * Deterministic scoring rules:
 * - severity weights: critical 25, high 12, medium 5, low 2, info 0
 * - eliminated findings contribute 0
 * - score = round(min(100, sum of weights of non-eliminated findings))
 * - bands: 0-14 "minimal", 15-39 "guarded", 40-69 "elevated", 70-100 "critical"
 * - breakdown reports the weighted points contributed per severity
 *   (pre-cap, eliminated findings excluded), so its values sum to the
 *   uncapped total. Heatmap per-vector score = min(100, sum of weights).
 */
export const FINSEC_SEVERITY_WEIGHTS: Record<FinssecSeverity, number> = {
  critical: 25,
  high: 12,
  medium: 5,
  low: 2,
  info: 0,
};

export function bandForScore(score: number): FinssecReport["riskBand"] {
  if (score <= 14) return "minimal";
  if (score <= 39) return "guarded";
  if (score <= 69) return "elevated";
  return "critical";
}

export function computeExposureScore(findings: FinssecFinding[]): {
  score: number;
  band: FinssecReport["riskBand"];
  breakdown: Record<FinssecSeverity, number>;
} {
  const breakdown: Record<FinssecSeverity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  let total = 0;
  for (const f of findings ?? []) {
    if (f.eliminated) continue;
    const w = FINSEC_SEVERITY_WEIGHTS[f.severity] ?? 0;
    breakdown[f.severity] = (breakdown[f.severity] ?? 0) + w;
    total += w;
  }
  const score = Math.round(Math.min(100, total));
  return { score, band: bandForScore(score), breakdown };
}

export function computeHeatmap(findings: FinssecFinding[]): FinssecHeatmapCell[] {
  const byVector = new Map<string, { raw: number; count: number }>();
  for (const f of findings ?? []) {
    const cell = byVector.get(f.vector) ?? { raw: 0, count: 0 };
    if (!f.eliminated) cell.raw += FINSEC_SEVERITY_WEIGHTS[f.severity] ?? 0;
    cell.count += 1;
    byVector.set(f.vector, cell);
  }
  return [...byVector.entries()].map(([vector, cell]) => ({
    vector,
    score: Math.min(100, cell.raw),
    findingCount: cell.count,
  }));
}

/**
 * Compound overlap: one NEW medium finding per pair of distinct vectors
 * present among the findings (only when 2+ distinct vectors appear).
 * Ids are prefixed "overlap:" and are deterministic for a given vector set.
 */
export function computeCompoundOverlaps(findings: FinssecFinding[]): FinssecFinding[] {
  const vectors: string[] = [];
  const counts = new Map<string, number>();
  for (const f of findings ?? []) {
    if (!counts.has(f.vector)) vectors.push(f.vector);
    counts.set(f.vector, (counts.get(f.vector) ?? 0) + 1);
  }
  if (vectors.length < 2) return [];

  const out: FinssecFinding[] = [];
  for (let i = 0; i < vectors.length; i += 1) {
    for (let j = i + 1; j < vectors.length; j += 1) {
      const a = vectors[i];
      const b = vectors[j];
      out.push({
        id: `overlap:${a}+${b}`,
        stepId: "overlap",
        severity: "medium",
        vector: "compound",
        title: `Cross-vector overlap: ${a} + ${b}`,
        detail:
          `Findings span both the "${a}" vector (${counts.get(a) ?? 0}) and the "${b}" vector ` +
          `(${counts.get(b) ?? 0}); combined exposure is greater than either vector alone.`,
        remediation: `Reduce findings in both the ${a} and ${b} vectors; compound overlaps clear only when one side is resolved.`,
      });
    }
  }
  return out;
}

/**
 * Timeline: one point per step. `at` is startedAt plus cumulative step
 * durations. `scoreAfter` is the exposure score of all findings belonging
 * to steps up to and including that step. `eliminatedCount` is cumulative.
 */
export function computeTimeline(
  steps: FinssecStepResult[],
  findings: FinssecFinding[],
  startedAt: string,
): FinssecTimelinePoint[] {
  const startMs = Date.parse(startedAt);
  const baseMs = Number.isFinite(startMs) ? startMs : 0;
  let cumulativeMs = 0;
  const seenStepIds = new Set<string>();

  return (steps ?? []).map((step) => {
    seenStepIds.add(step.stepId);
    cumulativeMs += step.durationMs || 0;
    const upto = (findings ?? []).filter((f) => seenStepIds.has(f.stepId));
    const { score } = computeExposureScore(upto);
    const eliminatedCount = upto.filter((f) => f.eliminated).length;
    return {
      stepId: step.stepId,
      label: step.label,
      at: new Date(baseMs + cumulativeMs).toISOString(),
      scoreAfter: score,
      eliminatedCount,
    };
  });
}
