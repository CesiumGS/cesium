import { describe, expect, it } from "vitest";
import { GpuTimer } from "../packages/core/src/gpu/GpuTimer.ts";
import annotations from "../bench/suite/annotations.json";
import { detectAlerts } from "../bench/suite/changepoints.mjs";
import {
  GPU_TIMER,
  MOTION_START,
  NEXT_ENGINE_TIMER,
  WEBGL_GPU_TIMER,
  comparableGpu,
  currentGpuTimer,
  currentGpuTimerSummary,
} from "../bench/suite/gpuTimer.mjs";
import { summarizeRun } from "../bench/suite/report.mjs";
import type { Summary } from "../bench/suite/data.ts";
import { incomparableScenes, sceneChanges } from "../bench/suite/headlines.ts";
import { checkBudgets } from "../bench/suite/scorecard.mjs";

/**
 * The GPU timer's change (version 2: overlapping passes counted once) is
 * marked in benchmark data: gpuP50 of another timer is never compared,
 * in summaries, alerts or budgets.
 */

interface Run {
  scene: string;
  scenario: string;
  config: string;
  rep: number;
  metrics: Record<string, unknown>;
}

const run = (
  config: string,
  gpuP50: number | undefined,
  gpuTimer?: number,
  rep = 0,
): Run => ({
  scene: "nyc",
  scenario: "cold-orbit",
  config,
  rep,
  metrics: {
    status: "ok",
    frameP50: 16.7,
    ...(gpuP50 === undefined ? {} : { gpuP50 }),
    ...(gpuTimer === undefined ? {} : { gpuTimer }),
  },
});

const results = (runs: Run[], baseline = runs[0]!.config) => ({
  date: "2026-11-08T01:00:00Z",
  commit: "c0ffee",
  baseline,
  environment: {},
  runs,
});

type Cell = {
  config: string;
  gpuTimer?: number;
  metrics: Record<string, { median: number }>;
};
const cells = (summary: unknown) =>
  (summary as { scenes: Cell[] }).scenes as Cell[];

describe("the GPU timer's version in benchmark results", () => {
  it("samples the engine's timer version, so a new engine timer needs a new one", () => {
    expect(NEXT_ENGINE_TIMER).toBe(GpuTimer.version);
    expect(GPU_TIMER).toBe(3);
  });

  it("keeps an older timer's gpuP50 apart", () => {
    const r = results([
      run("2.0@4d5609385a", 36), // before versions: timer 1
      run("2.0", 11, GPU_TIMER),
      run("1.147.0", undefined),
    ]);
    const current = currentGpuTimer(r);
    expect(current.runs[0]!.metrics).toMatchObject({ gpuSummedP50: 36 });
    expect(current.runs[0]!.metrics.gpuP50).toBeUndefined();
    expect(current.runs[1]).toBe(r.runs[1]);
    expect(current.runs[2]).toBe(r.runs[2]);
    // Not mutated, and the same object when nothing moves.
    expect(r.runs[0]!.metrics.gpuP50).toBe(36);
    expect(currentGpuTimer(current)).toBe(current);
  });

  it("summarizes gpuP50 only from the current timer, and says which", () => {
    const summary = summarizeRun(
      results([run("2.0@4d5609385a", 36), run("2.0", 11, GPU_TIMER)]),
    );
    const [old, now] = cells(summary);
    expect(old!.metrics.gpuP50).toBeUndefined();
    expect(old!.gpuTimer).toBeUndefined();
    expect(old!.metrics.frameP50).toBeDefined();
    expect(now!.metrics.gpuP50!.median).toBe(11);
    expect(now!.gpuTimer).toBe(GPU_TIMER);
  });

  it("keeps 1.x's WebGL timer as current, its own series, in runs and summaries", () => {
    const r = results([
      run("1.147.0", 30, WEBGL_GPU_TIMER),
      run("2.0", 11, GPU_TIMER),
    ]);
    expect(currentGpuTimer(r)).toBe(r);
    const [legacy, next] = cells(summarizeRun(r));
    expect(legacy!.metrics.gpuP50!.median).toBe(30);
    expect(legacy!.gpuTimer).toBe(WEBGL_GPU_TIMER);
    expect(next!.gpuTimer).toBe(GPU_TIMER);
    const stored = { scenes: [{ ...legacy! }] };
    expect(currentGpuTimerSummary(stored)).toBe(stored);
  });

  it("drops gpuP50 from a summary stored before timer versions", () => {
    const stale = {
      scenes: [
        { config: "2.0", metrics: { gpuP50: { median: 36 }, frameP50: {} } },
      ],
    };
    const current = currentGpuTimerSummary(stale);
    expect(current.scenes[0]!.metrics).not.toHaveProperty("gpuP50");
    expect(current.scenes[0]!.metrics).toHaveProperty("frameP50");
    const fresh = summarizeRun(results([run("2.0", 11, GPU_TIMER)]));
    expect(currentGpuTimerSummary(fresh)).toBe(fresh);
  });

  it("raises no change-point alert where the timer changed", () => {
    // 8 runs summed (36 ms), then 8 counted once (11 ms): one series
    // would show a 70% "improvement".
    const summaries = Array.from({ length: 16 }, (_, i) => ({
      name: `run${i}.json`,
      date: `2026-11-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
      commit: `c${i}`,
      hardware: "nvidia-lovelace",
      scenes: [
        {
          scene: "nyc",
          scenario: "cold-orbit",
          title: "NYC",
          config: "2.0",
          ...(i < 8 ? {} : { gpuTimer: GPU_TIMER }),
          metrics: {
            gpuP50: {
              median: (i < 8 ? 36 : 11) + (i % 3) * 0.01,
              low: 0,
              high: 0,
              values: [],
            },
          },
        },
      ],
    }));
    expect(detectAlerts(summaries, ["gpuP50"])).toEqual([]);
    // The same step within one timer is an alert.
    const within = summaries.map((s) => ({
      ...s,
      scenes: s.scenes.map((c) => ({ ...c, gpuTimer: GPU_TIMER })),
    }));
    expect(detectAlerts(within, ["gpuP50"]).map((a) => a.kind)).toEqual([
      "improvement",
    ]);
  });

  it("takes no budget ratio to a baseline of another timer", () => {
    const budget = {
      id: "gpu",
      metric: "gpuP50",
      setup: "2.0",
      maxRatio: 1.1,
      label: "GPU",
    };
    const mixed = results(
      [run("2.0@4d5609385a", 36, undefined), run("2.0", 11, GPU_TIMER)],
      "2.0@4d5609385a",
    );
    // Without the version, 11 / 36 would pass at 0.31.
    const [refused] = checkBudgets(mixed, [budget]);
    expect(refused!.scenes).toEqual([]);
    const same = results(
      [run("2.0@4d5609385a", 10, GPU_TIMER), run("2.0", 11, GPU_TIMER)],
      "2.0@4d5609385a",
    );
    const [taken] = checkBudgets(same, [budget]);
    expect(taken!.scenes.map((s: { value: number }) => s.value)).toEqual([1.1]);
  });

  it("is marked on the gpuP50 trend", () => {
    const note = annotations.annotations.find((a) =>
      a.short?.startsWith("GPU timer 2"),
    );
    expect(note).toMatchObject({ kind: "method", metrics: ["gpuP50"] });
  });

  it("is marked again where 2.0's sampling changed (timer 3)", () => {
    const note = annotations.annotations.find((a) =>
      a.short?.startsWith("GPU timer 3"),
    );
    expect(note).toMatchObject({ kind: "method" });
    expect(note!.metrics).toEqual(
      expect.arrayContaining(["gpuP50", "frameP95"]),
    );
  });
});

/** A trend of 16 summaries: 8 measured one way, then 8 another. */
function trend(
  cell: (i: number) => Record<string, unknown>,
  metric: string,
  value: (i: number) => number,
) {
  return Array.from({ length: 16 }, (_, i) => ({
    name: `run${i}.json`,
    date: `2026-11-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
    commit: `c${i}`,
    hardware: "mac-apple",
    scenes: [
      {
        scene: "aec-design-site",
        title: "AEC",
        config: "2.0",
        ...cell(i),
        metrics: {
          [metric]: {
            median: value(i) + (i % 3) * 0.01,
            low: 0,
            high: 0,
            values: [],
          },
        },
      },
    ],
  }));
}

describe("CS-1152's method changes in benchmark results", () => {
  it("keeps timer 2's gpuP50 (the smoothed value) apart from timer 3's", () => {
    const r = results([run("2.0@main", 290, 2), run("2.0", 600, GPU_TIMER)]);
    const current = currentGpuTimer(r);
    expect(current.runs[0]!.metrics).toMatchObject({ gpuSmoothedP50: 290 });
    expect(current.runs[0]!.metrics.gpuP50).toBeUndefined();
    expect(current.runs[1]).toBe(r.runs[1]);
  });

  it("raises no alert where 2.0's GPU sampling changed, and one within it", () => {
    const before = trend(
      (i) => ({ scenario: "cold-orbit", gpuTimer: i < 8 ? 2 : GPU_TIMER }),
      "gpuP50",
      (i) => (i < 8 ? 290 : 600),
    );
    expect(detectAlerts(before, ["gpuP50"])).toEqual([]);
    const within = trend(
      () => ({ scenario: "cold-orbit", gpuTimer: GPU_TIMER }),
      "gpuP50",
      (i) => (i < 8 ? 290 : 600),
    );
    expect(detectAlerts(within, ["gpuP50"]).map((a) => a.kind)).toEqual([
      "regression",
    ]);
  });

  it("raises no alert where the uncapped orbit's start changed, and one within it", () => {
    const before = trend(
      (i) => ({
        scenario: "uncapped-orbit",
        ...(i < 8 ? {} : { motionStart: MOTION_START }),
      }),
      "frameP95",
      (i) => (i < 8 ? 150 : 30),
    );
    expect(detectAlerts(before, ["frameP95"])).toEqual([]);
    const within = trend(
      () => ({ scenario: "uncapped-orbit", motionStart: MOTION_START }),
      "frameP95",
      (i) => (i < 8 ? 150 : 30),
    );
    expect(detectAlerts(within, ["frameP95"]).map((a) => a.kind)).toEqual([
      "improvement",
    ]);
  });

  it("moves an uncapped run's frame metrics apart when its motion started behind queued frames", () => {
    const uncapped = (motionStart?: number) => ({
      ...run("2.0", 600, GPU_TIMER),
      scenario: "uncapped-orbit",
      vsync: false,
      metrics: {
        status: "ok",
        frameP95: 150,
        gpuP50: 600,
        gpuTimer: GPU_TIMER,
        ...(motionStart ? { motionStart } : {}),
      },
    });
    const vsync = { ...run("2.0", 600, GPU_TIMER), vsync: true };
    const r = results([uncapped(), uncapped(MOTION_START), vsync]);
    const current = currentGpuTimer(r);
    expect(current.runs[0]!.metrics).toMatchObject({
      frameP95QueuedStart: 150,
    });
    expect(current.runs[0]!.metrics.frameP95).toBeUndefined();
    expect(current.runs[1]).toBe(r.runs[1]);
    expect(current.runs[2]).toBe(r.runs[2]);
    // A summary keeps how its motion started.
    const cell = cells(summarizeRun(results([uncapped(MOTION_START)])))[0]!;
    expect((cell as Cell & { motionStart?: number }).motionStart).toBe(
      MOTION_START,
    );
  });

  it("takes no GPU ratio between 1.x's timer and 2.0's", () => {
    const budget = {
      id: "gpu",
      metric: "gpuP50",
      setup: "2.0",
      maxRatio: 1.1,
      label: "GPU",
    };
    const mixed = results(
      [run("1.147.0", 30, WEBGL_GPU_TIMER), run("2.0", 20, GPU_TIMER)],
      "1.147.0",
    );
    expect(comparableGpu(WEBGL_GPU_TIMER, GPU_TIMER)).toBe(false);
    const [refused] = checkBudgets(mixed, [budget]);
    expect(refused!.scenes).toEqual([]);
    // The Overview's headline and its tile's reason.
    const summary = {
      name: "r.json",
      ...(summarizeRun(mixed) as object),
    } as unknown as Summary;
    expect(sceneChanges(summary, "gpuP50")).toEqual([]);
    expect(incomparableScenes(summary, "gpuP50")).toBe(1);
    expect(sceneChanges(summary, "frameP50")).toHaveLength(1);
  });
});
