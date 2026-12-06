// What a result's numbers mean when the way they're measured changes, so
// that numbers measured two ways are never one series.
//
// GPU time (RunMetrics.gpuTimer). 2.0's: 1 (absent: every result before
// 2026-11-07), each pass's interval summed; 2, overlapping passes
// counted once (src/gpu/GpuTimer.ts `version` 2), read as the timer's
// smoothed value every tick; 3 (CS-1152), the same engine timer, each
// measured frame's own result, never counted twice. 1.x's: 101, WebGL 2's
// TIME_ELAPSED query around the frame (bench/suite/frameTiming.ts,
// FRAME_TIMING.md), its own series beside 2.0's. As `dyno suite` keeps the old
// performance.memory heap apart (jsHeapReportedBytes), an older timer's
// gpuP50 moves to a key of its own (GPU_METRICS), which nothing
// summarizes, and gpuP50 holds only a current timer's. Trends,
// change-point alerts, the scorecard and budgets then see a series that
// starts at the first run of the current timer (annotations.json marks
// it), and a ratio between two timers is never taken (comparableGpu).
//
// The motion's start (RunMetrics.motionStart). Absent: the motion began
// behind whatever the settle had queued; 2 (CS-1152), with the GPU idle.
// That moves an uncapped orbit's frame intervals (requestAnimationFrame
// doesn't wait for the GPU there, so the settle can queue seconds of
// frames), so an uncapped run without it has its frame metrics moved
// apart the same way (QUEUED_START_METRICS).

/** 2.0's current GPU timer (Dyno's version: the engine's timer, sampled per measured frame). */
export const GPU_TIMER = 3;
/** What 2.0's runs record now (suite.ts `NextAdapter.gpuTimer`). */
export const NEXT_GPU_TIMER = GPU_TIMER;
/**
 * The engine timer (src/gpu/GpuTimer.ts `version`) that NEXT_GPU_TIMER
 * samples: a test ties them, so a new engine timer needs a new version
 * here.
 */
export const NEXT_ENGINE_TIMER = 2;

/** 1.x's GPU timer: WebGL 2's TIME_ELAPSED query (frameTiming.ts `WebGlFrameTimer.version`). */
export const WEBGL_GPU_TIMER = 101;

/** Whether a timer version is a current one (2.0's or 1.x's). */
export const isCurrentGpuTimer = (version) =>
  version === GPU_TIMER || version === WEBGL_GPU_TIMER;

/**
 * Whether two cells' or runs' GPU times compare: the same timer. 1.x's
 * and 2.0's don't (FRAME_TIMING.md): the GPU-paced orbit compares them.
 */
export const comparableGpu = (a, b) => (a ?? 1) === (b ?? 1);

/** The metrics the timer measures, and where each older timer's go. */
export const GPU_METRICS = {
  gpuP50: { 1: "gpuSummedP50", 2: "gpuSmoothedP50" },
  // How many frames gpuP50 rests on (older timers: `gpuSamplesTimer2`).
  gpuSamples: {},
};

/** The motion's start now (suite.ts `runScene`). */
export const MOTION_START = 2;

/** An uncapped orbit's frame metrics that the queued start moved, and where they go. */
export const QUEUED_START_METRICS = {
  frameP50: "frameP50QueuedStart",
  frameP95: "frameP95QueuedStart",
  frameP99: "frameP99QueuedStart",
  frameP999: "frameP999QueuedStart",
  frameStdDev: "frameStdDevQueuedStart",
  over33: "over33QueuedStart",
  over50: "over50QueuedStart",
  over100: "over100QueuedStart",
};

/** A run's timer version (1 when not recorded). */
export const gpuTimerOf = (metrics) => metrics?.gpuTimer ?? 1;

/** Where an older timer's `key` goes. */
const olderKey = (key, version) =>
  GPU_METRICS[key][version] ?? `${key}Timer${version}`;

/** An uncapped run whose motion began behind queued frames. */
const queuedStart = (run) =>
  run.vsync === false && run.metrics?.motionStart === undefined;

/**
 * `results` with every run's metrics of the current methods: an older
 * timer's GPU metrics, and a queued start's frame metrics, moved apart.
 * The same object when nothing moves.
 */
export function currentGpuTimer(results) {
  let changed = false;
  const runs = (results?.runs ?? []).map((run) => {
    const m = run.metrics;
    if (!m) {
      return run;
    }
    const version = gpuTimerOf(m);
    const moves = [
      ...(isCurrentGpuTimer(version)
        ? []
        : Object.keys(GPU_METRICS).map((k) => [k, olderKey(k, version)])),
      ...(queuedStart(run) ? Object.entries(QUEUED_START_METRICS) : []),
    ].filter(([k]) => m[k] !== undefined);
    if (!moves.length) {
      return run;
    }
    changed = true;
    const metrics = { ...m };
    for (const [from, to] of moves) {
      metrics[to] = metrics[from];
      delete metrics[from];
    }
    return { ...run, metrics };
  });
  return changed ? { ...results, runs } : results;
}

/**
 * A stored summary (summarizeRun) with metrics only of the current
 * methods: a cell summarized without a timer version (before versions
 * were recorded) or with an older one loses its GPU metrics, and an
 * uncapped orbit's cell without `motionStart` loses its frame metrics.
 * The same object when nothing changes.
 */
export function currentGpuTimerSummary(summary) {
  let changed = false;
  const scenes = (summary?.scenes ?? []).map((cell) => {
    if (!cell.metrics) {
      return cell;
    }
    const dropped = [
      ...(isCurrentGpuTimer(cell.gpuTimer) ? [] : Object.keys(GPU_METRICS)),
      ...(cell.scenario === "uncapped-orbit" && cell.motionStart === undefined
        ? Object.keys(QUEUED_START_METRICS)
        : []),
    ].filter((k) => cell.metrics[k] !== undefined);
    if (!dropped.length) {
      return cell;
    }
    changed = true;
    const metrics = { ...cell.metrics };
    for (const k of dropped) {
      delete metrics[k];
    }
    return { ...cell, metrics };
  });
  return changed ? { ...summary, scenes } : summary;
}
