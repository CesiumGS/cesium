// What dyno knows about this machine (CS-721): `dyno status` (busy, waiting
// for quiet, or quiet, and who started the current measurement), `dyno data
// status` (setup's datasets against the formats this code reads, CS-724) and
// `dyno storage status` (the stores outside the repository).
//
// The three states, for the machine and each target dyno controls:
//   busy               a measurement runs (dyno's run lock is held, or a
//                      measurement started with `measure start` runs);
//   waiting-for-quiet  a measurement is queued behind other work: callers
//                      start no heavy work (tests, builds) and let what runs
//                      finish, so the measurement isn't starved;
//   quiet              no measurement runs or waits.
// These three never change (callers read them). Each entry under `waiting`
// has its own state: waiting-for-quiet, queued, or waiting-for-lock (it left
// the quiet wait and its command is taking the run lock, which another run
// may hold; CS-1732). A measurement reads `running`, in `current`, only once
// it holds the lock and measures.
// The machine's own conditions say whether a queued measurement may start:
// `machine.quiet_enough` (machineConditions: foreground CPU, the GPU, power
// and thermal state; the load average where the CPU can't be split).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { cpus, homedir, loadavg } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { defaultLockFile, processAlive } from "../runLock.mjs";
import { cpuSplit, gpuBusy } from "../telemetry.mjs";

/** The datasets setup and the sky builder write, for the fake target. */
const FAKE_DATASETS = [
  ["sky", "sky pack", 2, "npm run sky -- build"],
  ["frames", "frames data", 1, "npm run setup"],
  ["designTiles", "design globe tiles", 1, "npm run setup"],
  ["smlib", "SMLib build", 1, "npm run setup"],
  ["occt", "Open CASCADE build", 1, "npm run setup"],
  ["slangc", "Slang compiler", 1, "npm run setup"],
  ["slangWasm", "Slang WebAssembly build", 1, "npm run setup"],
  ["step", "STEP samples", 1, "npm run setup"],
];

/**
 * Each dataset's recorded format against the one this code reads, with the
 * command that fixes it (CS-724's records). The fake target's are all
 * current except those DYNO_FAKE_STALE names (a comma-separated list).
 */
export async function dataStatus({ fake = false, env = process.env } = {}) {
  let rows;
  if (fake) {
    const stale = new Set(
      (env.DYNO_FAKE_STALE ?? "").split(",").filter(Boolean),
    );
    rows = FAKE_DATASETS.map(([name, label, format, command]) =>
      stale.has(name)
        ? {
            name,
            label,
            state: "outOfDate",
            found: format - 1 || 0,
            expected: format,
            fix: command,
            message: `${label}: out of date, run \`${command}\` (built as format ${format - 1 || 0}, this code reads format ${format}).`,
          }
        : {
            name,
            label,
            state: "current",
            found: format,
            expected: format,
            fix: command,
          },
    );
  } else {
    const { datasetStatuses } = await import("../../../scripts/dataStatus.mjs");
    const { DATASETS } = await import("../../../scripts/dataFormats.mjs");
    rows = datasetStatuses().map((s) => ({
      name: s.name,
      label: DATASETS[s.name]?.label ?? s.name,
      state: s.state,
      ...(s.found !== undefined ? { found: s.found } : {}),
      expected: s.expected,
      fix: DATASETS[s.name]?.command,
      ...(s.message ? { message: s.message } : {}),
    }));
  }
  return {
    datasets: rows,
    out_of_date: rows.filter((r) => r.state === "outOfDate").map((r) => r.name),
    missing: rows.filter((r) => r.state === "missing").map((r) => r.name),
  };
}

/** Why measuring is refused now (out-of-date data), as sentences. */
export function dataRefusals(data) {
  return data.datasets
    .filter((r) => r.state === "outOfDate")
    .map((r) => r.message);
}

const run = (file, args) => {
  try {
    return execFileSync(file, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    });
  } catch {
    return undefined;
  }
};

/**
 * The quiet rule's bars (CS-1179), each a named setting:
 *   DYNO_QUIET_FOREGROUND  foreground CPU per core (threads above background
 *                          priority), quiet below 0.2. macOS's preemptible
 *                          system daemons (Photos and media analysis,
 *                          Spotlight indexing) count on neither this bar
 *                          nor the background bar, at any priority and
 *                          whatever they use (CS-1721, CS-1724); they are
 *                          reported, not counted;
 *   DYNO_QUIET_GPU         the GPU's busy share, percent, quiet below 15;
 *   DYNO_QUIET_BACKGROUND  background CPU per core (not those daemons),
 *                          quiet below 0.2: the noise test found heavy
 *                          background work moves results
 *                          (bench/suite/DESIGN.md); "off" reports it without
 *                          counting it;
 *   DYNO_QUIET_LOAD        the one-minute load average per core, quiet below
 *                          0.3: the fallback where the CPU can't be split by
 *                          priority. Where it can, the load is reported only.
 */
export function quietBars(env = process.env) {
  const settings = quietBarSettings(env);
  return {
    foreground: settings.foreground.value,
    background: settings.background.value,
    gpu: settings.gpu.value,
    load: settings.load.value,
  };
}

/**
 * Each quiet bar with where it came from (CS-1410): `value` (null: the
 * background bar is off), its `default`, and `source`, "default" or the
 * setting that moved it. A setting that can't be read (not a number, or
 * below 0) leaves the default, and the source says "default".
 */
export function quietBarSettings(env = process.env) {
  const bar = (name, fallback) => {
    const raw = env[name];
    if (raw === undefined || raw === "") {
      return { value: fallback, default: fallback, source: "default" };
    }
    if (name === "DYNO_QUIET_BACKGROUND" && raw === "off") {
      return { value: null, default: fallback, source: name };
    }
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0
      ? { value, default: fallback, source: name }
      : { value: fallback, default: fallback, source: "default" };
  };
  return {
    foreground: bar("DYNO_QUIET_FOREGROUND", 0.2),
    background: bar("DYNO_QUIET_BACKGROUND", 0.2),
    gpu: bar("DYNO_QUIET_GPU", 15),
    load: bar("DYNO_QUIET_LOAD", 0.3),
  };
}

const round2 = (v) => Math.round(v * 100) / 100;

/** How many preemptible processes `dyno status` names. */
const PREEMPTIBLE_NAMED = 3;

/**
 * The largest preemptible system processes (CS-1721) over the readings:
 * each one's mean cores (a reading it is missing from is zero), largest
 * first, the top few. They are what `dyno status` names as excluded.
 */
function meanPreemptible(readings) {
  const sums = new Map();
  for (const r of readings) {
    for (const p of r.preemptible ?? []) {
      const key = `${p.pid} ${p.name}`;
      sums.set(key, {
        pid: p.pid,
        name: p.name,
        cores: (sums.get(key)?.cores ?? 0) + p.cores,
      });
    }
  }
  return [...sums.values()]
    .map((p) => ({ ...p, cores: round2(p.cores / readings.length) }))
    .filter((p) => p.cores > 0)
    .sort((a, b) => b.cores - a.cores)
    .slice(0, PREEMPTIBLE_NAMED);
}

/** Blocks for `ms`: machineConditions is synchronous, like its callers. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * The machine's conditions for a measurement (CS-1179's rule). On macOS:
 * foreground CPU per core, background CPU per core and the GPU's busy
 * share each under its own bar (DYNO_QUIET_BACKGROUND=off reports
 * background CPU without counting it). Where the CPU can't be split by
 * priority, the load average per core decides, as before, and `cpu` says
 * so. Also the power source and the thermal state (macOS's pmset;
 * elsewhere unknown).
 *
 * A thread's %CPU is the scheduler's average over the last few seconds,
 * and a background thread's priority is raised for moments while a
 * foreground thread waits on it, so one reading jumps. The CPU and GPU
 * figures are each the mean of `readings` readings `gapMs` apart (four
 * over a second and a half), or one reading while a measurement runs
 * (`measuring`). `os`, `run`, `load`, `cores`, `readings`, `gapMs` and
 * `sleep` are for tests and the fake target.
 */
export function machineConditions({
  env = process.env,
  os = process.platform,
  run: runner = run,
  load: loadAverage = loadavg,
  cores = cpus().length,
  readings = 4,
  gapMs = 500,
  sleep = sleepSync,
  measuring = false,
} = {}) {
  const bars = quietBars(env);
  // While a measurement runs, nothing waits on these figures: one reading.
  if (measuring) {
    readings = 1;
  }
  const [one] = loadAverage();
  const reasons = [];
  const cpuReadings = [];
  const gpuReadings = [];
  for (let i = 0; i < readings; i++) {
    if (i > 0) {
      sleep(gapMs);
    }
    const c = cpuSplit({ os, run: runner });
    if (c) {
      cpuReadings.push(c);
    }
    const g = gpuBusy({ os, run: runner });
    if (g !== undefined) {
      gpuReadings.push(g);
    }
    if (!c && g === undefined) {
      // Nothing to read on this platform: one try is enough.
      break;
    }
  }
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
  const split = cpuReadings.length
    ? {
        foregroundCores: round2(
          mean(cpuReadings.map((r) => r.foregroundCores)),
        ),
        backgroundCores: round2(
          mean(cpuReadings.map((r) => r.backgroundCores)),
        ),
        preemptibleCores: round2(
          mean(cpuReadings.map((r) => r.preemptibleCores ?? 0)),
        ),
        preemptible: meanPreemptible(cpuReadings),
      }
    : undefined;
  // Windows has no load average (Node reports 0).
  const load =
    os === "win32"
      ? {
          one_minute: null,
          cores,
          per_core: null,
          quiet_below: bars.load,
          counted: false,
        }
      : {
          one_minute: round2(one),
          cores,
          per_core: round2(one / cores),
          quiet_below: bars.load,
          counted: !split,
        };
  let cpu;
  if (split) {
    cpu = {
      read: "thread priorities (ps -M -A)",
      readings: cpuReadings.length,
      cores,
      foreground_cores: split.foregroundCores,
      foreground_per_core: round2(split.foregroundCores / cores),
      foreground_quiet_below: bars.foreground,
      background_cores: split.backgroundCores,
      background_per_core: round2(split.backgroundCores / cores),
      background_quiet_below: bars.background,
      background_counted: bars.background !== null,
      // Preemptible system work (CS-1721): reported, never counted.
      preemptible_cores: split.preemptibleCores,
      preemptible_per_core: round2(split.preemptibleCores / cores),
      preemptible_counted: false,
      preemptible_processes: split.preemptible,
      preemptible_note:
        "macOS's preemptible system work (Photos and media analysis, Spotlight indexing) isn't counted: it yields to foreground work",
    };
    if (cpu.foreground_per_core >= bars.foreground) {
      reasons.push(
        `foreground CPU ${cpu.foreground_cores} cores on ${cores} (${cpu.foreground_per_core} per core, quiet below ${bars.foreground})`,
      );
    }
    if (bars.background !== null && cpu.background_per_core >= bars.background) {
      reasons.push(
        `background CPU ${cpu.background_cores} cores on ${cores} (${cpu.background_per_core} per core, quiet below ${bars.background})`,
      );
    }
  } else {
    cpu = {
      read: null,
      note:
        os === "win32"
          ? "this platform's CPU isn't split by priority and has no load average: CPU isn't checked"
          : "this platform's CPU isn't split by priority: the load average decides",
    };
    if (load.per_core !== null && load.per_core >= bars.load) {
      reasons.push(
        `load ${load.one_minute} on ${cores} cores (${load.per_core} per core, quiet below ${bars.load})`,
      );
    }
  }
  const busy = gpuReadings.length
    ? Math.round(mean(gpuReadings))
    : undefined;
  const gpu =
    busy === undefined
      ? {
          busy_percent: null,
          quiet_below: bars.gpu,
          read: null,
          note:
            os === "darwin"
              ? "the GPU driver didn't report Device Utilization %: the GPU isn't checked"
              : "the GPU's busy share isn't read on this platform: the GPU isn't checked",
        }
      : {
          busy_percent: busy,
          quiet_below: bars.gpu,
          read: "IOAccelerator Device Utilization % (ioreg)",
          readings: gpuReadings.length,
        };
  if (busy !== undefined && busy >= bars.gpu) {
    reasons.push(`GPU ${busy}% busy (quiet below ${bars.gpu}%)`);
  }
  let power = "unknown";
  let thermal = "unknown";
  if (os === "darwin") {
    const batt = runner("pmset", ["-g", "batt"]);
    if (batt) {
      power = /AC Power/.test(batt)
        ? "ac"
        : /Battery Power/.test(batt)
          ? "battery"
          : "unknown";
    }
    const therm = runner("pmset", ["-g", "therm"]);
    if (therm !== undefined) {
      const limit = /CPU_Speed_Limit\s*=\s*(\d+)/.exec(therm);
      thermal = limit && Number(limit[1]) < 100 ? "limited" : "nominal";
    }
  }
  if (power === "battery") {
    reasons.push("on battery power");
  }
  if (thermal === "limited") {
    reasons.push("thermally limited");
  }
  return {
    load,
    cpu,
    gpu,
    power,
    thermal,
    quiet_enough: reasons.length === 0,
    reasons,
  };
}

/**
 * The fake target's machine: macOS-shaped `ps` and `ioreg` output made from
 * DYNO_FAKE_FOREGROUND and DYNO_FAKE_BACKGROUND (cores; 0.5 and 0.2 by
 * default) and DYNO_FAKE_GPU (percent; 2), read by the real parsers and
 * judged by the real rule, on 8 cores with a load average of 0.5.
 */
export function fakeMachineConditions({
  env = process.env,
  measuring = false,
} = {}) {
  const figure = (name, fallback) => {
    const value = Number(env[name] ?? fallback);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const thread = (percent, pri) =>
    `         1         ${percent.toFixed(1)} S    ${pri}T   0:00.01   0:00.01`;
  const outputs = {
    ps: [
      "USER   PID   TT   %CPU STAT PRI     STIME     UTIME COMMAND",
      thread(figure("DYNO_FAKE_FOREGROUND", 0.5) * 100, 31),
      thread(figure("DYNO_FAKE_BACKGROUND", 0.2) * 100, 4),
      `me   4612   ??   ${(figure("DYNO_FAKE_PREEMPTIBLE", 0) * 100).toFixed(1)} R    31T   0:00.10   0:00.15 /System/Library/PrivateFrameworks/MediaAnalysis.framework/Versions/A/mediaanalysisd`,
    ].join("\n"),
    ioreg: `"PerformanceStatistics" = {"Device Utilization %"=${figure("DYNO_FAKE_GPU", 2)}}`,
    pmset: "Now drawing from 'AC Power'\nCPU_Speed_Limit = 100",
  };
  return machineConditions({
    env,
    os: "darwin",
    run: (file) => outputs[file],
    load: () => [0.5, 0.5, 0.5],
    cores: 8,
    gapMs: 0,
    sleep: () => {},
    measuring,
  });
}

/** The run lock's holder, if a live process holds it. */
export function lockHolder({ env = process.env } = {}) {
  const file = defaultLockFile(env);
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    const holder = JSON.parse(readFileSync(file, "utf8"));
    return processAlive(holder.pid) ? { ...holder, file } : undefined;
  } catch {
    return undefined;
  }
}

const seconds = (from, now) =>
  Math.max(0, Math.round((now - Date.parse(from)) / 1000));

/**
 * The machine's state and the measurements behind it. `measurements` is
 * the measure store's live records (measure.mjs) and `now` its clock (the
 * fake target's is simulated).
 */
export function machineState({ holder, measurements, now, conditions }) {
  const running = measurements.find((m) => m.state === "running");
  const waiting = measurements.filter(
    (m) =>
      m.state === "waiting-for-quiet" ||
      m.state === "queued" ||
      m.state === "waiting-for-lock",
  );
  let current = null;
  if (running) {
    current = {
      handle: running.handle,
      kind: running.kind,
      via: running.requested_by.via,
      ...(running.requested_by.caller
        ? { caller: running.requested_by.caller }
        : {}),
      since: running.started,
      for_seconds: seconds(running.started, now),
    };
  } else if (holder) {
    current = {
      ...(holder.measurement ? { handle: holder.measurement } : {}),
      command: holder.command,
      via: holder.via ?? "cli",
      ...(holder.caller ? { caller: holder.caller } : {}),
      ...(holder.item ? { item: holder.item } : {}),
      ...(holder.worktree ? { worktree: holder.worktree } : {}),
      pid: holder.pid,
      since: holder.start,
      for_seconds: seconds(holder.start, now),
    };
  }
  const state = current
    ? "busy"
    : waiting.length
      ? "waiting-for-quiet"
      : "quiet";
  return {
    state,
    current,
    waiting: waiting.map((m) => ({
      handle: m.handle,
      kind: m.kind,
      state: m.state,
      via: m.requested_by.via,
      ...(m.requested_by.caller ? { caller: m.requested_by.caller } : {}),
      since: m.requested,
      for_seconds: seconds(m.requested, now),
    })),
    conditions,
  };
}

/** The size and file count of a folder, walking it, without what `skip` names. */
function folderSize(directory, skip = () => false) {
  let bytes = 0;
  let files = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (skip(path)) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        bytes += statSync(path).size;
        files++;
      }
    }
  };
  walk(directory);
  return { bytes, files };
}

/** The stores dyno reads and writes, outside the repository. */
export async function storageStatus({ env = process.env, fake = false } = {}) {
  const bench = join(homedir(), ".cesium-bench");
  const stores = fake
    ? [
        { name: "results", path: "/fake/results" },
        { name: "datasets", path: "/fake/datasets" },
        { name: "servers", path: "/fake/servers" },
        { name: "measurements", path: "/fake/dyno" },
      ]
    : [
        { name: "results", path: env.BENCH_RESULTS ?? join(bench, "results") },
        {
          // The datasets' own folder: the results store (CS-734) shares
          // ~/.cesium-bench/store and is counted on its own lines.
          name: "datasets",
          path: join((await import("../store.mjs")).storeDirectory(), "datasets"),
        },
        { name: "servers", path: env.DYNO_SERVERS ?? join(bench, "servers") },
        { name: "measurements", path: env.DYNO_STATE ?? join(bench, "dyno") },
      ];
  const { storeExclusion } = await import("../storage/paths.mjs");
  return {
    stores: stores.map((s, i) => {
      if (fake) {
        return { ...s, exists: true, bytes: 1000 * (i + 1), files: i + 1 };
      }
      if (!existsSync(s.path)) {
        return { ...s, exists: false, bytes: 0, files: 0 };
      }
      // The results row leaves out the store inside it (CS-734): the store
      // has its own lines, and counting it twice would mislead.
      const skip = s.name === "results" ? storeExclusion(s.path) : undefined;
      return { ...s, exists: true, ...folderSize(s.path, skip) };
    }),
  };
}

/** Bytes as a person reads them. */
export function bytesLabel(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}
