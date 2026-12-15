import React, { useEffect, useState } from "react";
import { ShieldCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { FinssecStepResult } from "@/lib/finsec";

const SCHEDULE_KEY = "fo-finsec-schedule-v1";

function readSchedule(): boolean {
  try {
    return localStorage.getItem(SCHEDULE_KEY) === "weekly";
  } catch {
    return false;
  }
}

interface RunSweepButtonProps {
  onRun: () => void;
  running: boolean;
  disabled?: boolean;
  progress?: number;
  /** Steps completed so far (used only for the percent label fallback). */
  steps?: FinssecStepResult[];
}

export function RunSweepButton({ onRun, running, disabled, progress = 0, steps }: RunSweepButtonProps) {
  const [weekly, setWeekly] = useState<boolean>(() => readSchedule());

  useEffect(() => {
    try {
      localStorage.setItem(SCHEDULE_KEY, weekly ? "weekly" : "off");
    } catch {
      // storage unavailable — schedule preference is best-effort
    }
  }, [weekly]);

  const pct = Math.max(0, Math.min(100, Math.round(progress ? progress : steps && steps.length > 0 ? (steps.length / 15) * 100 : 0)));
  const isDisabled = Boolean(disabled) || running;

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button
        type="button"
        onClick={onRun}
        disabled={isDisabled}
        className="min-h-[44px] min-w-[44px] px-6"
        aria-live="polite"
      >
        {running ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            Sweeping... {pct}%
          </>
        ) : (
          <>
            <ShieldCheck className="mr-2 h-4 w-4" aria-hidden="true" />
            Run FINSEC
          </>
        )}
      </Button>
      <div className="flex min-h-[44px] items-center gap-2">
        <Switch id="finsec-weekly-schedule" checked={weekly} onCheckedChange={setWeekly} disabled={running} />
        <Label htmlFor="finsec-weekly-schedule" className="text-sm">
          Weekly auto-schedule
          <span className="block text-xs font-normal text-muted-foreground">
            {weekly ? "On — a weekly on-device reminder preference" : "Off"}
          </span>
        </Label>
      </div>
    </div>
  );
}

export default RunSweepButton;
