import React, { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useListEntities, useListAssets, useListDocuments, useListTransactions, useCreateDocument,
} from "@workspace/api-client-react";
import { ShieldCheck, Info, History, Download } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FINSEC_TOOL_REGISTRY, FinssecHistoryStore, runFinssecSweep,
} from "@/lib/finsec";
import type { FinssecReport, FinssecStepResult, FinssecSweepInput } from "@/lib/finsec";
import { PacmanProgress, ReportDashboard, RunSweepButton, StepCard, ToolRegistry } from "@/components/finsec";

const BASE = (import.meta.env.BASE_URL ?? "").replace(/\/$/, "");

/** Relative-only helpers for endpoints without a generated hook (watchlist, notifications). */
async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

function localStorageKeyNamesOnly(): Record<string, string> {
  // SECURITY: only key NAMES are passed to the engine; values are always "".
  const out: Record<string, string> = {};
  try {
    for (const key of Object.keys(localStorage)) out[key] = "";
  } catch {
    // storage unavailable — empty snapshot
  }
  return out;
}

export default function FinsecPage() {
  const [running, setRunning] = useState(false);
  const [percent, setPercent] = useState(0);
  const [liveSteps, setLiveSteps] = useState<FinssecStepResult[]>([]);
  const [report, setReport] = useState<FinssecReport | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  // The store reads/writes localStorage itself (default storage). Created once per mount.
  const storeRef = useRef<FinssecHistoryStore | null>(null);
  if (!storeRef.current) storeRef.current = new FinssecHistoryStore();
  const store = storeRef.current;

  const entitiesQuery = useListEntities();
  const assetsQuery = useListAssets();
  const documentsQuery = useListDocuments();
  const transactionsQuery = useListTransactions();
  const watchlistQuery = useQuery<unknown[]>({
    queryKey: ["finsec-watchlist"],
    queryFn: () => fetchJson<unknown[]>("/api/watchlist/"),
  });
  const notificationsQuery = useQuery<unknown[]>({
    queryKey: ["finsec-notifications"],
    queryFn: () => fetchJson<unknown[]>("/api/notifications"),
  });
  const createDocument = useCreateDocument();

  const loading =
    entitiesQuery.isLoading || assetsQuery.isLoading || documentsQuery.isLoading ||
    transactionsQuery.isLoading || watchlistQuery.isLoading || notificationsQuery.isLoading;

  function buildInput(): FinssecSweepInput {
    return {
      entities: (entitiesQuery.data as unknown[]) ?? [],
      assets: (assetsQuery.data as unknown[]) ?? [],
      transactions: (transactionsQuery.data as unknown[]) ?? [],
      documents: (documentsQuery.data as unknown[]) ?? [],
      watchlist: Array.isArray(watchlistQuery.data) ? watchlistQuery.data : [],
      notifications: Array.isArray(notificationsQuery.data) ? notificationsQuery.data : [],
      localStorage: localStorageKeyNamesOnly(),
      serviceWorkerPresent: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    };
  }

  async function handleRun() {
    if (running) return;
    setRunning(true);
    setPercent(0);
    setLiveSteps([]);
    setReport(null);
    try {
      const result = await runFinssecSweep(buildInput(), {
        onStep: (stepResult, progress) => {
          setLiveSteps((prev) => [...prev, stepResult]);
          setPercent(progress.percent);
        },
      });
      setReport(result);
      setPercent(100);
      try {
        store.record(result);
        setHistoryVersion((v) => v + 1);
      } catch {
        // history is best-effort (quota / unavailable storage)
      }
      toast.success(`FINSEC sweep complete — exposure score ${result.exposureScore} (${result.riskBand}).`);
    } catch {
      toast.error("FINSEC sweep failed on this device.");
    } finally {
      setRunning(false);
    }
  }

  async function handleAddToVault(r: FinssecReport) {
    try {
      await createDocument.mutateAsync({
        data: {
          title: `FINSEC audit ${r.startedAt.slice(0, 10)}`,
          description: `FINSEC exposure score ${r.exposureScore} (${r.riskBand}); ${r.findings.length} findings. Sealed on device.`,
          fileType: "other",
          tags: "finsec",
          ocrText: JSON.stringify(r),
        },
      });
      toast.success("Report added to Family Office Vault.");
    } catch {
      toast.error("Could not add report to the vault.");
    }
  }

  function handleExportJson(r: FinssecReport) {
    const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finsec-audit-${r.startedAt.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportCsv(r: FinssecReport) {
    const esc = (v: string | number | boolean | undefined) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = "id,stepId,severity,vector,title,detail,remediation,eliminated";
    const lines = r.findings.map((f) =>
      [f.id, f.stepId, f.severity, f.vector, f.title, f.detail, f.remediation ?? "", f.eliminated ? "true" : "false"].map(esc).join(","),
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finsec-findings-${r.startedAt.slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const history = useMemo(() => {
    void historyVersion;
    return {
      count: store.count(),
      series: store.weeklySeries(52),
      comparison: store.compareLast(10),
      reports: store.list(),
    };
  }, [store, historyVersion]);

  function downloadHistoryCsv() {
    const csv = store.toCsv();
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finsec-history-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const displaySteps = report ? report.steps : liveSteps;
  const displayFindings = report ? report.findings : [];
  const cmp = history.comparison;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ShieldCheck className="h-6 w-6" aria-hidden="true" /> FINSEC
        </h1>
        <p className="text-muted-foreground">
          Sovereign exposure sweep for this Family Office — scores what the office (and an AI adversary) can see.
        </p>
      </div>

      <Alert>
        <Info className="h-4 w-4" aria-hidden="true" />
        <AlertTitle>Runs entirely on this device</AlertTitle>
        <AlertDescription>
          FINSEC makes no network requests and sends no data anywhere. The 5 toolchain steps are skipped because the
          external toolchain is not installed in this environment — they did not run.
          {loading ? " Loading office data for the sweep…" : ""}
        </AlertDescription>
      </Alert>

      <Tabs defaultValue="sweep" className="w-full">
        <TabsList className="grid h-auto w-full grid-cols-2 sm:w-auto">
          <TabsTrigger value="sweep" className="min-h-[44px] min-w-[44px]">Sweep</TabsTrigger>
          <TabsTrigger value="history" className="min-h-[44px] min-w-[44px]">
            <History className="mr-1 h-4 w-4" aria-hidden="true" /> History
          </TabsTrigger>
        </TabsList>

        <TabsContent value="sweep" className="space-y-6 pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Run sweep</CardTitle>
              <CardDescription>
                Scans entities, assets, transactions, documents, watchlist, notifications, and browser storage keys
                (key names only — never values).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <RunSweepButton onRun={handleRun} running={running} progress={percent} steps={liveSteps} />
              <PacmanProgress steps={displaySteps} percent={running ? percent : report ? 100 : percent} running={running} />
            </CardContent>
          </Card>

          {displaySteps.length > 0 && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {displaySteps.map((step) => (
                <StepCard key={step.stepId} step={step} findings={displayFindings} />
              ))}
            </div>
          )}

          {report && (
            <ReportDashboard
              report={report}
              onSeal={async (r) => {
                setReport(r);
              }}
              onAddToVault={handleAddToVault}
              onExportJson={handleExportJson}
              onExportCsv={handleExportCsv}
            />
          )}

          <ToolRegistry tools={FINSEC_TOOL_REGISTRY} />
        </TabsContent>

        <TabsContent value="history" className="space-y-6 pt-4">
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
              <CardDescription>Stored on this device only (localStorage). {history.count} sweep(s) recorded.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm">
                  <span className="font-semibold">Last sweep:</span>{" "}
                  {cmp.current ? `${cmp.current.exposureScore} (${cmp.current.riskBand})` : "—"}
                </p>
                <p className="text-sm">
                  <span className="font-semibold">Previous:</span>{" "}
                  {cmp.previous ? `${cmp.previous.exposureScore} (${cmp.previous.riskBand})` : "—"}
                </p>
                <Badge variant="secondary">
                  Delta: {cmp.delta === null ? "—" : cmp.delta > 0 ? `+${cmp.delta}` : String(cmp.delta)}
                </Badge>
                <Button type="button" variant="outline" onClick={downloadHistoryCsv} disabled={history.count === 0} className="min-h-[44px] min-w-[44px]">
                  <Download className="mr-2 h-4 w-4" aria-hidden="true" /> Download CSV
                </Button>
              </div>

              <div>
                <p className="mb-2 text-sm font-semibold">Last 52 weeks</p>
                {history.count === 0 ? (
                  <p className="text-sm text-muted-foreground">No sweeps recorded yet. Run FINSEC to start the series.</p>
                ) : (
                  <div className="overflow-x-auto pb-1" aria-label="52 week exposure score series">
                    <div className="flex h-32 min-w-[640px] items-end gap-1">
                      {history.series.map((w) => (
                        <div key={w.isoWeek} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${w.isoWeek}: score ${w.score}, ${w.runs} run(s)`}>
                          <span className="text-[10px] tabular-nums text-muted-foreground">{w.runs ? w.score : ""}</span>
                          <div
                            className={`w-full rounded-t-sm ${w.runs === 0 ? "bg-muted" : w.score >= 70 ? "bg-red-600" : w.score >= 40 ? "bg-amber-500" : w.score >= 15 ? "bg-sky-600" : "bg-emerald-600"}`}
                            style={{ height: `${w.runs === 0 ? 4 : Math.max(6, Math.min(100, w.score))}%` }}
                          />
                          <span className="max-w-full truncate text-[9px] text-muted-foreground">{w.isoWeek.slice(5)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {history.count > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Started</th>
                        <th className="py-2 pr-3 font-medium">Score</th>
                        <th className="py-2 pr-3 font-medium">Band</th>
                        <th className="py-2 pr-3 font-medium">Findings</th>
                        <th className="py-2 font-medium">Duration</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...history.reports].slice(-10).reverse().map((r, i) => (
                        <tr key={`${r.startedAt}-${i}`} className="border-b last:border-0">
                          <td className="whitespace-nowrap py-2 pr-3 tabular-nums">{new Date(r.startedAt).toLocaleString()}</td>
                          <td className="py-2 pr-3 tabular-nums font-semibold">{r.exposureScore}</td>
                          <td className="py-2 pr-3">{r.riskBand}</td>
                          <td className="py-2 pr-3 tabular-nums">{r.findings.length}</td>
                          <td className="py-2 tabular-nums">{r.durationMs} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
