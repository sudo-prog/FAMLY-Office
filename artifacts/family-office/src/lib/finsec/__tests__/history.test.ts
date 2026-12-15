import { test } from "node:test";
import assert from "node:assert/strict";
import { FinssecHistoryStore } from "../history";
import type { FinssecReport, FinssecStorageLike } from "../types";

function memStorage(): FinssecStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

function report(overrides: Partial<FinssecReport> = {}): FinssecReport {
  return {
    schemaVersion: 1,
    startedAt: "2026-11-04T00:00:00.000Z",
    finishedAt: "2026-11-04T00:00:05.000Z",
    durationMs: 5000,
    exposureScore: 10,
    riskBand: "minimal",
    steps: [],
    findings: [],
    heatmap: [],
    timeline: [],
    toolchain: [],
    ...overrides,
  } as FinssecReport;
}

test("record then list returns 1; count reflects it", () => {
  const store = new FinssecHistoryStore(memStorage());
  assert.equal(store.count(), 0);
  store.record(report({ exposureScore: 42 }));
  assert.equal(store.count(), 1);
  const list = store.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].exposureScore, 42);
});

test("cap at 52 entries, dropping oldest", () => {
  const store = new FinssecHistoryStore(memStorage());
  for (let i = 0; i < 60; i += 1) store.record(report({ exposureScore: i }));
  assert.equal(store.count(), 52);
  const list = store.list();
  assert.equal(list[0].exposureScore, 8); // oldest 8 dropped
  assert.equal(list[list.length - 1].exposureScore, 59);
});

test("weeklySeries returns 52 zero-filled entries ending at current week", () => {
  const store = new FinssecHistoryStore(memStorage());
  const series = store.weeklySeries();
  assert.equal(series.length, 52);
  assert.ok(series.every((w) => w.runs === 0 && w.score === 0));
  // Last entry must equal the current ISO week key.
  const nowKey = store.weeklySeries(1)[0].week;
  assert.equal(series[series.length - 1].week, nowKey);
  // Consecutive entries are distinct weeks.
  assert.equal(new Set(series.map((w) => w.week)).size, 52);
});

test("weeklySeries with a recent report populates the final week", () => {
  const store = new FinssecHistoryStore(memStorage());
  const nowIso = new Date().toISOString();
  store.record(report({ startedAt: nowIso, finishedAt: nowIso, exposureScore: 33 }));
  const series = store.weeklySeries(4);
  assert.equal(series.length, 4);
  const last = series[series.length - 1];
  assert.equal(last.runs, 1);
  assert.equal(last.score, 33);
});

test("compareLast delta is current minus previous", () => {
  const store = new FinssecHistoryStore(memStorage());
  assert.deepEqual(store.compareLast(), { current: null, previous: null, delta: null });
  store.record(report({ exposureScore: 30 }));
  let cmp = store.compareLast();
  assert.equal(cmp.current?.exposureScore, 30);
  assert.equal(cmp.previous, null);
  assert.equal(cmp.delta, null);
  store.record(report({ exposureScore: 18 }));
  cmp = store.compareLast();
  assert.equal(cmp.current?.exposureScore, 18);
  assert.equal(cmp.previous?.exposureScore, 30);
  assert.equal(cmp.delta, -12);
});

test("toCsv header is the exact required string", () => {
  const store = new FinssecHistoryStore(memStorage());
  assert.equal(store.toCsv().split("\n")[0], "startedAt,finishedAt,exposureScore,riskBand,findings,eliminated,durationMs");
  store.record(report({ exposureScore: 7, durationMs: 123, findings: [{ id: "a", stepId: "s", severity: "low", vector: "v", title: "t", detail: "d" }] as any }));
  const csv = store.toCsv();
  const lines = csv.split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[1], "2026-11-04T00:00:00.000Z,2026-11-04T00:00:05.000Z,7,minimal,1,0,123");
});

test("clear removes all entries", () => {
  const store = new FinssecHistoryStore(memStorage());
  store.record(report());
  store.clear();
  assert.equal(store.count(), 0);
  assert.deepEqual(store.list(), []);
});

test("null storage: record/list are no-ops that never throw", () => {
  const store = new FinssecHistoryStore(null);
  store.record(report());
  assert.equal(store.count(), 0);
  assert.deepEqual(store.list(), []);
});
