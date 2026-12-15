import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { FinssecFinding, FinssecSeverity, FinssecStepResult } from "@/lib/finsec";

const SEVERITY_CLASS: Record<FinssecSeverity, string> = {
  critical: "bg-red-600 text-white border-red-600",
  high: "bg-orange-600 text-white border-orange-600",
  medium: "bg-amber-500 text-black border-amber-500",
  low: "bg-sky-600 text-white border-sky-600",
  info: "bg-muted text-muted-foreground border-border",
};

export function severityClass(severity: FinssecSeverity): string {
  return SEVERITY_CLASS[severity] ?? SEVERITY_CLASS.info;
}

interface StepCardProps {
  step: FinssecStepResult;
  findings: FinssecFinding[];
  defaultOpen?: boolean;
}

export function StepCard({ step, findings, defaultOpen = false }: StepCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const stepFindings = findings.filter((f) => f.stepId === step.stepId);
  const findingCount = stepFindings.length;

  const statusBadge =
    step.status === "done" ? (
      <Badge className="border-emerald-600 bg-emerald-600 text-white">done</Badge>
    ) : step.status === "skipped" ? (
      // NOTE: Badge is whitespace-nowrap, so keep this short enough to fit a
      // 390 px viewport; the full explanation is in the summary below.
      <Badge
        variant="outline"
        title="Skipped: the external toolchain is not installed in this environment — this step did not run."
        className="border-dashed border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
      >
        skipped
      </Badge>
    ) : (
      <Badge variant="destructive">failed</Badge>
    );

  return (
    <Card className="overflow-hidden">
      <CardHeader className="p-0">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-h-[44px] w-full flex-wrap items-center gap-2 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
            {step.index}
          </span>
          <span className="min-w-0 flex-1 basis-40">
            <span className="block truncate text-sm font-semibold">{step.label}</span>
            <span className="block truncate text-xs text-muted-foreground">{step.vector}</span>
          </span>
          <Badge variant="secondary" className="shrink-0">{step.mode}</Badge>
          {statusBadge}
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </CardHeader>
      <CardContent className="space-y-2 px-4 pb-4 pt-1">
        <p className="text-sm text-muted-foreground">{step.summary}</p>
        <p className="text-xs text-muted-foreground">
          {findingCount} finding{findingCount === 1 ? "" : "s"} · {step.durationMs} ms
          {step.eliminatedCount > 0 ? ` · ${step.eliminatedCount} eliminated` : ""}
        </p>

        {open && (
          <div className="space-y-3 border-t pt-3" aria-label={`Findings for ${step.label}`}>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">View in Expanded Mode</p>
            {stepFindings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No findings for this step.</p>
            ) : (
              stepFindings.map((f) => (
                <div key={f.id} className="min-w-0 space-y-1 rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={severityClass(f.severity)}>{f.severity}</Badge>
                    <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{f.title}</span>
                  </div>
                  <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{f.detail}</p>
                  {f.remediation ? (
                    <p className="text-sm">
                      <span className="font-medium">Remediation:</span>{" "}
                      <span className="text-muted-foreground [overflow-wrap:anywhere]">{f.remediation}</span>
                    </p>
                  ) : null}
                </div>
              ))
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default StepCard;
