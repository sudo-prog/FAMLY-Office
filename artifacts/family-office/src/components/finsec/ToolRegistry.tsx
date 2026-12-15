import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Copy, Wrench } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FINSEC_TOOL_REGISTRY, isValidToolRepo, mergeToolRegistry } from "@/lib/finsec";
import type { FinssecToolDef } from "@/lib/finsec";

const TOOLS_KEY = "fo-finsec-tools-v1";
const BEST_OF_WEEK_KEY = "fo-finsec-bestofweek-v1";
// Tails' persistent storage lives under the `amnesia` session user's home
// (/home/amnesia/Persistent). Keep this in sync with scripts/install-famly.sh.
const INSTALL_BASE = "/home/amnesia/Persistent/famly-office/tools";

function readStoredTools(): FinssecToolDef[] {
  try {
    const raw = localStorage.getItem(TOOLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FinssecToolDef[]) : [];
  } catch {
    return [];
  }
}

function readBestOfWeek(): boolean {
  try {
    return localStorage.getItem(BEST_OF_WEEK_KEY) === "on";
  } catch {
    return false;
  }
}

function slugFromRepo(repo: string): string {
  const parts = repo.replace(/\.git\/?$/, "").split("/").filter(Boolean);
  return (parts[parts.length - 1] ?? "tool").toLowerCase();
}

interface ToolRegistryProps {
  tools: FinssecToolDef[];
  onAdd?: (tool: FinssecToolDef) => void;
}

export function ToolRegistry({ tools, onAdd }: ToolRegistryProps) {
  const [extraTools, setExtraTools] = useState<FinssecToolDef[]>(() => readStoredTools());
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [bestOfWeek, setBestOfWeek] = useState<boolean>(() => readBestOfWeek());

  useEffect(() => {
    try {
      localStorage.setItem(BEST_OF_WEEK_KEY, bestOfWeek ? "on" : "off");
    } catch {
      // best-effort
    }
  }, [bestOfWeek]);

  // Effective registry: engine defaults, merging prop tools, then locally added tools (extra wins via mergeToolRegistry).
  const registry = useMemo<FinssecToolDef[]>(
    () => mergeToolRegistry(mergeToolRegistry(FINSEC_TOOL_REGISTRY, tools ?? []), extraTools),
    [tools, extraTools],
  );

  const trimmed = url.trim();
  const valid = trimmed.length > 0 && isValidToolRepo(trimmed);

  function handleValidate() {
    if (!trimmed) {
      setError("Paste a GitHub repository URL to add it to the local registry.");
      return;
    }
    if (!isValidToolRepo(trimmed)) {
      setError("Enter an https://github.com/<owner>/<repo> URL — other hosts and paths are not accepted.");
      return;
    }
    setError(null);
  }

  function handleAdd() {
    if (!isValidToolRepo(trimmed)) {
      handleValidate();
      return;
    }
    const id = slugFromRepo(trimmed);
    const tool: FinssecToolDef = {
      id,
      name: id,
      repo: trimmed,
      phase: 3,
      purpose: "User-added tool (registry only — not executed by FINSEC).",
    };
    const next = mergeToolRegistry(extraTools, [tool]);
    setExtraTools(next);
    try {
      localStorage.setItem(TOOLS_KEY, JSON.stringify(next));
    } catch {
      // best-effort persistence
    }
    if (onAdd) onAdd(tool);
    setUrl("");
    setError(null);
    toast.success("Added to local tool registry.");
  }

  async function copyInstall(tool: FinssecToolDef) {
    const cmd = `git clone --depth 1 ${tool.repo} ${INSTALL_BASE}/${tool.id}`;
    try {
      await navigator.clipboard.writeText(cmd);
      toast.success("Install command copied.");
    } catch {
      toast.error("Could not copy — select the command text manually.");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wrench className="h-5 w-5" aria-hidden="true" /> Tool Registry
        </CardTitle>
        <CardDescription>
          Registry only. FINSEC never downloads, executes, or fetches these repositories — tool steps stay skipped until a
          tool is installed on this device by you.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="finsec-tool-repo">GitHub repository URL</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="finsec-tool-repo"
              type="url"
              inputMode="url"
              placeholder="https://github.com/owner/repo"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              onBlur={handleValidate}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "finsec-tool-repo-error" : undefined}
              className="min-h-[44px] flex-1"
            />
            <Button type="button" onClick={handleAdd} disabled={!valid} className="min-h-[44px] min-w-[44px]">
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add to registry
            </Button>
          </div>
          {error ? (
            <p id="finsec-tool-repo-error" role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          ) : trimmed && !valid ? (
            <p className="text-sm text-muted-foreground">Must be an https://github.com/&lt;owner&gt;/&lt;repo&gt; path.</p>
          ) : null}
        </div>

        <div className="flex min-h-[44px] items-center gap-3">
          <Switch id="finsec-bestofweek" checked={bestOfWeek} onCheckedChange={setBestOfWeek} />
          <Label htmlFor="finsec-bestofweek" className="text-sm">
            Best-of-Week suggestions
            <span className="block text-xs font-normal text-muted-foreground">
              Off by default. The weekly suggestion check requires network access and is therefore disabled in the
              sovereign/offline posture — turning this on only saves the preference on this device.
            </span>
          </Label>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold">Registered tools ({registry.length})</p>
          {registry.map((tool) => {
            const cmd = `git clone --depth 1 ${tool.repo} ${INSTALL_BASE}/${tool.id}`;
            return (
              <div key={tool.id} className="space-y-2 rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="text-sm font-medium [overflow-wrap:anywhere]">{tool.name}</span>
                    <span className="block break-all font-mono text-xs text-muted-foreground">{tool.repo}</span>
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{tool.purpose}</span>
                  </span>
                  <Badge variant="outline">phase {tool.phase}</Badge>
                  <Button type="button" variant="outline" size="sm" onClick={() => copyInstall(tool)} className="min-h-[44px] min-w-[44px]">
                    <Copy className="mr-1 h-3 w-3" aria-hidden="true" /> Copy install command
                  </Button>
                </div>
                <code className="block break-all rounded bg-muted px-2 py-1 font-mono text-xs">{cmd}</code>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

export default ToolRegistry;
