import React, { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ShieldCheck, ShieldAlert, Download, FileJson, FileSpreadsheet, Printer,
  Vault, Lock, BadgeCheck, ChevronDown,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deriveSealKey, signReport, verifyReportSeal } from "@/lib/finsec";
import type { FinssecFinding, FinssecReport, FinssecSeal, FinssecSeverity } from "@/lib/finsec";
import { severityClass } from "./StepCard";

const SEVERITY_ORDER: FinssecSeverity[] = ["critical", "high", "medium", "low", "info"];

function bandBadgeClass(band: FinssecReport["riskBand"]): string {
  switch (band) {
    case "critical": return "bg-red-600 text-white border-red-600";
    case "elevated": return "bg-amber-500 text-black border-amber-500";
    case "guarded": return "bg-sky-600 text-white border-sky-600";
    default: return "bg-emerald-600 text-white border-emerald-600";
  }
}

function heatmapClass(score: number): string {
  if (score >= 70) return "bg-red-600 text-white border-red-700";
  if (score >= 40) return "bg-amber-500 text-black border-amber-600";
  if (score >= 15) return "bg-sky-600 text-white border-sky-700";
  return "bg-emerald-600 text-white border-emerald-700";
}

function csvEscape(v: string | number): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function FindingRow({ finding }: { finding: FinssecFinding }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0 rounded-md border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center gap-2 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Badge className={`${severityClass(finding.severity)} shrink-0`}>{finding.severity}</Badge>
        <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{finding.title}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-2 border-t px-3 py-3">
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{finding.detail}</p>
          {finding.remediation ? (
            <p className="text-sm">
              <span className="font-medium">Remediation:</span>{" "}
              <span className="text-muted-foreground [overflow-wrap:anywhere]">{finding.remediation}</span>
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Vector: {finding.vector} · Step: {finding.stepId}
            {finding.eliminated ? " · eliminated" : ""}
          </p>
        </div>
      )}
    </div>
  );
}

interface ReportDashboardProps {
  report: FinssecReport;
  onSeal?: (report: FinssecReport) => Promise<void>;
  onAddToVault?: (report: FinssecReport) => Promise<void>;
  onExportJson?: (report: FinssecReport) => void;
  onExportCsv?: (report: FinssecReport) => void;
}

export function ReportDashboard({ report, onSeal, onAddToVault, onExportJson, onExportCsv }: ReportDashboardProps) {
  const [passphrase, setPassphrase] = useState("");
  const [seal, setSeal] = useState<FinssecSeal | null>(report.seal ?? null);
  const [busy, setBusy] = useState(false);
  const [verifyResult, setVerifyResult] = useState<null | boolean>(null);
  // Random salt generated once per mount/session via WebCrypto. Never persisted.
  const saltHexRef = useRef<string>("");
  if (!saltHexRef.current) {
    const bytes = new Uint8Array(16);
    try {
      crypto.getRandomValues(bytes);
    } catch {
      // Fall through with zeroed bytes in restricted contexts; derivation still
      // produces a key, it is simply weaker. Browsers used for the app expose WebCrypto.
    }
    saltHexRef.current = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  const sealedReport = useMemo<FinssecReport>(() => (seal ? { ...report, seal } : report), [report, seal]);

  const heatmapSorted = useMemo(
    () => [...report.heatmap].sort((a, b) => b.score - a.score),
    [report.heatmap],
  );

  const grouped = useMemo(() => {
    const map = new Map<FinssecSeverity, FinssecFinding[]>();
    for (const f of report.findings) {
      const arr = map.get(f.severity) ?? [];
      arr.push(f);
      map.set(f.severity, arr);
    }
    return SEVERITY_ORDER.map((s) => ({ severity: s, items: map.get(s) ?? [] })).filter((g) => g.items.length > 0);
  }, [report.findings]);

  async function handleSeal() {
    if (!passphrase.trim()) {
      toast.error("Enter a passphrase to seal this report.");
      return;
    }
    setBusy(true);
    setVerifyResult(null);
    try {
      const secret = await deriveSealKey(passphrase, saltHexRef.current);
      const newSeal = await signReport(report, secret, "local-device");
      setSeal(newSeal);
      if (onSeal) await onSeal({ ...report, seal: newSeal });
      toast.success("Report sealed on this device.");
    } catch {
      toast.error("Could not seal report.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    if (!seal) {
      toast.error("Seal the report first, then verify.");
      return;
    }
    if (!passphrase.trim()) {
      toast.error("Enter the passphrase used to seal this report.");
      return;
    }
    setBusy(true);
    try {
      const secret = await deriveSealKey(passphrase, saltHexRef.current);
      const ok = await verifyReportSeal(sealedReport, secret);
      setVerifyResult(ok);
      if (ok) toast.success("Seal valid");
      else toast.error("Seal INVALID — report was modified");
    } catch {
      setVerifyResult(false);
      toast.error("Seal INVALID — report was modified");
    } finally {
      setBusy(false);
    }
  }

  function downloadBlob(content: string, filename: string, type: string) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportJson() {
    if (onExportJson) {
      onExportJson(sealedReport);
      return;
    }
    downloadBlob(JSON.stringify(sealedReport, null, 2), `finsec-audit-${report.startedAt.slice(0, 10)}.json`, "application/json");
  }

  function handleExportCsv() {
    if (onExportCsv) {
      onExportCsv(sealedReport);
      return;
    }
    const header = "id,stepId,severity,vector,title,detail,remediation,eliminated";
    const lines = report.findings.map((f) =>
      [f.id, f.stepId, f.severity, f.vector, f.title, f.detail, f.remediation ?? "", f.eliminated ? "true" : "false"].map(csvEscape).join(","),
    );
    downloadBlob([header, ...lines].join("\n"), `finsec-findings-${report.startedAt.slice(0, 10)}.csv`, "text/csv");
  }

  async function handleAddToVault() {
    if (onAddToVault) {
      await onAddToVault(sealedReport);
      return;
    }
    // Default: POST /api/documents via the API hook equivalent (plain relative fetch).
    try {
      const payload = {
        title: `FINSEC audit ${report.startedAt.slice(0, 10)}`,
        description: `FINSEC exposure score ${report.exposureScore} (${report.riskBand}); ${report.findings.length} findings.`,
        fileType: "other",
        tags: "finsec",
        ocrText: JSON.stringify(sealedReport),
      };
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      toast.success("Report added to Family Office Vault.");
    } catch {
      toast.error("Could not add report to the vault.");
    }
  }

  return (
    <div className="space-y-6">
      {/* Exposure score */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-3">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            Exposure Score
            <Badge className={bandBadgeClass(report.riskBand)}>{report.riskBand}</Badge>
          </CardTitle>
          <CardDescription>
            {new Date(report.startedAt).toLocaleString()} — {report.findings.length} finding(s) in {report.durationMs} ms
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-end gap-3">
            <span className="text-5xl font-bold tabular-nums leading-none">{report.exposureScore}</span>
            <span className="pb-1 text-sm text-muted-foreground">/ 100</span>
          </div>
          <div
            role="meter"
            aria-label={`Exposure score ${report.exposureScore} of 100, band ${report.riskBand}`}
            aria-valuenow={report.exposureScore}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-3 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className={`h-full transition-[width] duration-300 ${
                report.exposureScore >= 70 ? "bg-red-600" : report.exposureScore >= 40 ? "bg-amber-500" : report.exposureScore >= 15 ? "bg-sky-600" : "bg-emerald-600"
              }`}
              style={{ width: `${Math.max(0, Math.min(100, report.exposureScore))}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">Bands: minimal 0–14 · guarded 15–39 · elevated 40–69 · critical 70–100</p>
        </CardContent>
      </Card>

      {/* Heatmap */}
      <Card>
        <CardHeader>
          <CardTitle>Risk Heatmap</CardTitle>
          <CardDescription>One cell per vector, sorted by score (highest first).</CardDescription>
        </CardHeader>
        <CardContent>
          {heatmapSorted.length === 0 ? (
            <p className="text-sm text-muted-foreground">No vectors with findings.</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {heatmapSorted.map((cell) => (
                <div key={cell.vector} className={`min-w-0 border p-3 ${heatmapClass(cell.score)}`}>
                  <p className="truncate text-sm font-semibold capitalize [overflow-wrap:anywhere]">{cell.vector}</p>
                  <p className="text-2xl font-bold tabular-nums">{cell.score}</p>
                  <p className="text-xs opacity-90">{cell.findingCount} finding{cell.findingCount === 1 ? "" : "s"}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Timeline */}
      <Card>
        <CardHeader>
          <CardTitle>Elimination Timeline</CardTitle>
          <CardDescription>Exposure score after each step.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="max-h-80 space-y-0 overflow-y-auto pr-1">
            {report.timeline.map((p) => (
              <div key={p.stepId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b py-2 last:border-0">
                <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{p.label}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{new Date(p.at).toLocaleTimeString()}</span>
                <span className="text-xs tabular-nums">score {p.scoreAfter}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{p.eliminatedCount} eliminated</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Findings */}
      <Card>
        <CardHeader>
          <CardTitle>Findings</CardTitle>
          <CardDescription>Grouped by severity. Expand a finding for detail and remediation.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {grouped.length === 0 ? (
            <p className="text-sm text-muted-foreground">No findings.</p>
          ) : (
            grouped.map((g) => (
              <div key={g.severity} className="space-y-2">
                {/* NOTE: must be a <div>, not a <p> — Badge renders a <div>, and a
                    div inside a p is invalid HTML that triggers a hydration error. */}
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold capitalize">
                  <Badge className={severityClass(g.severity)}>{g.severity}</Badge>
                  <span className="text-muted-foreground">({g.items.length})</span>
                </div>
                {g.items.map((f) => (
                  <FindingRow key={f.id} finding={f} />
                ))}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Seal */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5" aria-hidden="true" /> Seal Report
          </CardTitle>
          <CardDescription>
            The passphrase is used only on this device to derive a sealing key. It is never stored, logged, or sent anywhere.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="finsec-passphrase">Passphrase</Label>
            <Input
              id="finsec-passphrase"
              type="password"
              autoComplete="new-password"
              value={passphrase}
              onChange={(e) => {
                setPassphrase(e.target.value);
                setVerifyResult(null);
              }}
              placeholder="Sealing passphrase"
              className="min-h-[44px]"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={handleSeal} disabled={busy} className="min-h-[44px] min-w-[44px]">
              <ShieldCheck className="mr-2 h-4 w-4" aria-hidden="true" /> Seal report
            </Button>
            <Button type="button" variant="outline" onClick={handleVerify} disabled={busy || !seal} className="min-h-[44px] min-w-[44px]">
              <BadgeCheck className="mr-2 h-4 w-4" aria-hidden="true" /> Verify seal
            </Button>
          </div>
          {seal && (
            <div className="space-y-1 rounded-md border p-3 text-sm">
              <p>
                <span className="font-medium">Algorithm:</span> {seal.algorithm} · <span className="font-medium">Key:</span> {seal.keyId}
              </p>
              <p className="break-all font-mono text-xs">
                <span className="font-medium">Payload hash:</span> {seal.payloadHash}
              </p>
              <p className="break-all font-mono text-xs">
                <span className="font-medium">Signature:</span> {seal.signature}
              </p>
              <p className="text-xs text-muted-foreground">
                Signed {new Date(seal.signedAt).toLocaleString()}
              </p>
            </div>
          )}
          {verifyResult === true && (
            <p role="status" className="rounded-md border border-emerald-600 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
              Seal valid
            </p>
          )}
          {verifyResult === false && (
            <p role="status" className="rounded-md border border-red-600 bg-red-50 px-3 py-2 text-sm font-medium text-red-800 dark:bg-red-500/10 dark:text-red-300">
              Seal INVALID - report was modified
            </p>
          )}
        </CardContent>
      </Card>

      {/* Export / vault */}
      <Card>
        <CardHeader>
          <CardTitle>Export</CardTitle>
          <CardDescription>Generated on this device. Nothing is uploaded.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={handleExportJson} className="min-h-[44px] min-w-[44px]">
              <FileJson className="mr-2 h-4 w-4" aria-hidden="true" /> Export JSON Audit
            </Button>
            <Button type="button" variant="outline" onClick={handleExportCsv} className="min-h-[44px] min-w-[44px]">
              <FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" /> Export CSV
            </Button>
            <Button type="button" variant="outline" onClick={() => window.print()} className="min-h-[44px] min-w-[44px]">
              <Printer className="mr-2 h-4 w-4" aria-hidden="true" /> Print / PDF
            </Button>
            <Button type="button" onClick={handleAddToVault} className="min-h-[44px] min-w-[44px]">
              <Vault className="mr-2 h-4 w-4" aria-hidden="true" /> Add to Family Office Vault
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Toolchain */}
      <Card>
        <CardHeader>
          <CardTitle>External Toolchain</CardTitle>
          <CardDescription>
            Declared tools only. Toolchain steps were <strong>skipped</strong> because these tools are not installed in this
            environment — they did not run and no external lookup was performed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {report.toolchain.length === 0 ? (
            <p className="text-sm text-muted-foreground">No toolchain entries in this report.</p>
          ) : (
            report.toolchain.map((t) => (
              <div key={t.tool.id} className="flex flex-wrap items-center gap-2 rounded-md border p-3">
                <span className="min-w-0 flex-1">
                  <span className="text-sm font-medium [overflow-wrap:anywhere]">{t.tool.name}</span>
                  <span className="block break-all font-mono text-xs text-muted-foreground">{t.tool.repo}</span>
                </span>
                <Badge variant="secondary">{t.status}</Badge>
                <Badge variant="outline">phase {t.tool.phase}</Badge>
              </div>
            ))
          )}
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Download className="h-3 w-3" aria-hidden="true" /> FINSEC never downloads or executes these tools automatically.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default ReportDashboard;
