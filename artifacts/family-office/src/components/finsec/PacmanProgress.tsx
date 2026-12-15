import React from "react";
import { FINSEC_STEPS } from "@/lib/finsec";
import type { FinssecStepResult } from "@/lib/finsec";

interface PacmanProgressProps {
  steps: FinssecStepResult[];
  total?: number;
  percent: number;
  running: boolean;
}

export function PacmanProgress({ steps, total = FINSEC_STEPS.length, percent, running }: PacmanProgressProps) {
  const byIndex = new Map<number, FinssecStepResult>();
  for (const s of steps) byIndex.set(s.index, s);

  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const nextStep = FINSEC_STEPS.find((d) => !byIndex.has(d.index));
  const currentLabel = running && nextStep ? nextStep.label : steps.length > 0 ? "Sweep complete" : "Not started";
  const skippedCount = steps.filter((s) => s.status === "skipped").length;

  // Pac-Man "pellet rail": 15 segments, one per FINSEC step. Done = solid,
  // skipped (toolchain) = amber dashed (visibly different), pending = muted.
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium" aria-live="polite">
          {currentLabel}
        </p>
        <p className="text-sm tabular-nums text-muted-foreground">{clamped}%</p>
      </div>

      <div
        role="progressbar"
        aria-label="FINSEC sweep progress"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        className="flex w-full gap-1"
      >
        {Array.from({ length: total }, (_, i) => {
          const step = byIndex.get(i + 1) ?? steps[i];
          const def = FINSEC_STEPS[i];
          const isSkipped = step?.status === "skipped";
          const isDone = step?.status === "done";
          const isFailed = step?.status === "failed";
          const label = step?.label ?? def?.label ?? `Step ${i + 1}`;
          return (
            <div
              key={i}
              title={`${label}${isSkipped ? " — toolchain not installed (skipped)" : ""}`}
              aria-hidden="true"
              className={[
                "h-4 min-w-0 flex-1 rounded-sm border",
                isDone
                  ? "border-emerald-600 bg-emerald-500"
                  : isFailed
                    ? "border-red-600 bg-red-500"
                    : isSkipped
                      ? "border-dashed border-amber-500 bg-amber-200/60"
                      : "border-border bg-muted",
              ].join(" ")}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500 align-middle" aria-hidden="true" /> done
        </span>
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-amber-500 bg-amber-200/60 align-middle" aria-hidden="true" /> toolchain skipped ({skippedCount})
        </span>
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-muted align-middle" aria-hidden="true" /> pending
        </span>
      </div>
    </div>
  );
}

export default PacmanProgress;
