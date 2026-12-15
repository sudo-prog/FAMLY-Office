import type { FinssecReport, FinssecStorageLike } from "./types";

export const FINSEC_HISTORY_KEY = "fo-finsec-history-v1";
export const FINSEC_HISTORY_MAX = 52;

function defaultStorage(): FinssecStorageLike | null {
  try {
    const ls = (globalThis as any).localStorage as FinssecStorageLike | undefined;
    if (ls && typeof ls.getItem === "function") return ls;
  } catch {
    // SSR / restricted environments: no storage.
  }
  return null;
}

function isoWeekKey(date: Date): { year: number; week: number; key: string } {
  // ISO 8601 week date: week starts Monday; week 1 contains the first Thursday.
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // Mon=0 ... Sun=6
  d.setUTCDate(d.getUTCDate() - dayNum + 3); // Thursday of this week
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const fDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fDayNum + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000));
  const year = d.getUTCFullYear();
  const key = `${year}-W${String(week).padStart(2, "0")}`;
  return { year, week, key };
}

export class FinssecHistoryStore {
  private readonly storage: FinssecStorageLike | null;

  constructor(storage?: FinssecStorageLike | null) {
    this.storage = storage === undefined ? defaultStorage() : storage;
  }

  private read(): FinssecReport[] {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(FINSEC_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as FinssecReport[]) : [];
    } catch {
      return [];
    }
  }

  private write(reports: FinssecReport[]): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(FINSEC_HISTORY_KEY, JSON.stringify(reports));
    } catch {
      // Quota / unavailable storage is non-fatal; history is best-effort.
    }
  }

  record(report: FinssecReport): void {
    const reports = this.read();
    reports.push(report);
    const trimmed = reports.length > FINSEC_HISTORY_MAX ? reports.slice(reports.length - FINSEC_HISTORY_MAX) : reports;
    this.write(trimmed);
  }

  list(): FinssecReport[] {
    return this.read();
  }

  count(): number {
    return this.read().length;
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(FINSEC_HISTORY_KEY);
    } catch {
      // ignore
    }
  }

  weeklySeries(weeks = 52): { week: string; isoWeek: string; score: number; runs: number }[] {
    const reports = this.read();
    const byWeek = new Map<string, FinssecReport[]>();
    for (const r of reports) {
      const { key } = isoWeekKey(new Date(r.startedAt));
      const arr = byWeek.get(key) ?? [];
      arr.push(r);
      byWeek.set(key, arr);
    }

    const now = new Date();
    const out: { week: string; isoWeek: string; score: number; runs: number }[] = [];
    for (let back = weeks - 1; back >= 0; back -= 1) {
      const d = new Date(now.getTime() - back * 7 * 24 * 3600 * 1000);
      const { key } = isoWeekKey(d);
      const weekReports = byWeek.get(key) ?? [];
      const score = weekReports.length ? weekReports[weekReports.length - 1].exposureScore : 0;
      out.push({ week: key, isoWeek: key, score, runs: weekReports.length });
    }
    return out;
  }

  compareLast(n = 52): { current: FinssecReport | null; previous: FinssecReport | null; delta: number | null } {
    const reports = this.read();
    void n;
    if (reports.length === 0) return { current: null, previous: null, delta: null };
    const current = reports[reports.length - 1];
    const previous = reports.length > 1 ? reports[reports.length - 2] : null;
    return {
      current,
      previous,
      delta: previous ? current.exposureScore - previous.exposureScore : null,
    };
  }

  toCsv(): string {
    const header = "startedAt,finishedAt,exposureScore,riskBand,findings,eliminated,durationMs";
    const lines = this.read().map((r) => {
      const eliminated = (r.findings ?? []).filter((f) => f.eliminated).length;
      return [r.startedAt, r.finishedAt, String(r.exposureScore), r.riskBand, String((r.findings ?? []).length), String(eliminated), String(r.durationMs)].join(",");
    });
    return [header, ...lines].join("\n");
  }
}
