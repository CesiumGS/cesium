// `dyno analysis compare`, `trend` and `bisect` (CS-773): verdicts over stored
// runs, each with its noise estimate, for a program or a person who can't open
// Dyno's Compare and Trends pages.
//
// They read run summaries (`<id>.summary.json`) and nothing else: never a
// run's full record, and no GPU. Measured values stay in the store: a
// verdict says "faster", "slower" or "can't tell" with a ratio, an interval
// and a noise share, and the medians themselves appear only with --values
// (`dyno result show`'s rule).
//
// What a verdict claims. Every metric in ALERT_METRICS is lower-is-better, so
// "faster" means a lower value and "slower" a higher one. The interval is a
// 95 percent bootstrap interval over each run's own repetitions (stats.mjs,
// `ratio`): it is the repetition-to-repetition noise inside one run, which is
// precision. Two runs that agree can share the same error, and drift between
// sessions isn't in the interval. So a difference is called only when the
// interval excludes 1 and the change is at least MIN_CHANGE; with fewer than
// MIN_REPS repetitions, a zero baseline, or an interval that spans 1, the
// answer is "can't tell", with the reason. "Can't tell" never means "the same".
//
// Devices. A timing comparison across two devices says nothing about the
// engine, so `compare` refuses (exit 4) runs from different devices, and
// `trend` keeps a series per device (the rule CS-738 sets for Dyno's pages).
// Two runs with device IDs are the same device when the IDs agree. A run
// without one (a machine that isn't enrolled, or a run from before devices)
// is matched on its alias, class and hardware, and the output says so.
import { readFileSync } from "node:fs";
import { changePoints, ALERT_METRICS } from "../changepoints.mjs";
import { setupOf } from "../engines.mjs";
import { currentGpuTimerSummary } from "../gpuTimer.mjs";
import { median, ratio, summarize } from "../stats.mjs";
import { findRunFile } from "../storage/runs.mjs";
import { resultsDirectory } from "../studyVerdict.mjs";
import { DynoError } from "./dispatch.mjs";
import { listMeasurements, storeDirectory } from "./measure.mjs";
import { identity, summariesIn } from "./result.mjs";

/** A difference smaller than this is not called (the alerts' threshold too). */
export const MIN_CHANGE = 0.03;
/** Repetitions a run needs per metric before its interval means anything. */
export const MIN_REPS = 3;
/** Runs a series needs before a change point is looked for (alerts: 6). */
export const MIN_RUNS = 6;

export const CAVEAT =
  "The interval is the repetition-to-repetition noise inside each run: precision, not accuracy. " +
  "Two runs that agree can share the same error, and drift between sessions is not in it. " +
  "\"Can't tell\" means the data can't separate the runs, not that they match.";

const round = (x, digits = 4) =>
  Number.isFinite(x) ? Number(x.toFixed(digits)) : null;
const percent = (x) =>
  `${x >= 0 ? "+" : "-"}${(Math.abs(x) * 100).toFixed(1)}%`;
const share = (x) => `${(x * 100).toFixed(1)}%`;

// ------------------------------------------------------------------ the store

/** The summaries a command reads: the fake target's runs, or the store's. */
function runsIn({ env, fake }) {
  if (fake) {
    return fakeSummaries(env);
  }
  return summariesIn(resultsDirectory(env))
    .filter((e) => e.summary)
    .map((e) => ({ ...e.summary, id: e.summary.id ?? e.id }));
}

/**
 * The fake target's finished measurements as summaries, deterministic: each
 * run's one metric (cpuP50) with three repetitions spread by its noise, on
 * one device. Nothing here is measured.
 */
function fakeSummaries(env) {
  return listMeasurements(storeDirectory({ env, fake: true }))
    .filter((m) => m.result?.metrics?.cpuP50)
    .map((m) => {
      const { ratio: r, noise } = m.result.metrics.cpuP50;
      return {
        id: m.result.run_id,
        date: m.finished,
        purpose: "baseline",
        commit: m.result.run_id,
        device: { alias: "fake", class: "fake" },
        validity: { valid: 1, warning: 0, invalid: 0 },
        scenes: [
          {
            scene: "fake",
            scenario: "cold-orbit",
            config: "2.0",
            metrics: {
              cpuP50: {
                values: [r * (1 - noise), r, r * (1 + noise)],
                median: r,
              },
            },
          },
        ],
      };
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function summaryOf(id, { env, fake }) {
  if (!/^[\w.@+-]+$/.test(id)) {
    throw new DynoError("usage", `not a run id: ${id}`);
  }
  if (fake) {
    const found = fakeSummaries(env).find((s) => s.id === id);
    if (!found) {
      throw new DynoError("problem", `no run ${id} in the fake target`);
    }
    return found;
  }
  const directory = resultsDirectory(env);
  const file = findRunFile(directory, `${id}.summary.json`);
  if (!file) {
    throw new DynoError("problem", `no run ${id} in ${directory} or its store`);
  }
  try {
    return { ...JSON.parse(readFileSync(file, "utf8")), id };
  } catch {
    throw new DynoError("problem", `the summary of run ${id} is not valid JSON`);
  }
}

// ----------------------------------------------------------------- the device

/** What a summary says about its device. */
export function deviceOf(summary) {
  const alias = summary.device?.alias ?? summary.machine;
  return {
    ...(summary.device?.id ? { id: summary.device.id } : {}),
    ...(alias ? { alias } : {}),
    ...(summary.device?.class ? { class: summary.device.class } : {}),
    ...(typeof summary.hardware === "string"
      ? { hardware: summary.hardware }
      : {}),
  };
}

/**
 * Whether two runs are from one device: { same, by, reason }. Device IDs
 * decide when both runs have one; otherwise the alias, class and hardware
 * must agree (`by: "alias"`: it can't tell two identical machines apart).
 * A run that names no device can't be placed.
 */
export function sameDevice(a, b) {
  const da = deviceOf(a);
  const db = deviceOf(b);
  if (da.id && db.id) {
    return da.id === db.id
      ? { same: true, by: "id" }
      : {
          same: false,
          by: "id",
          reason: "the two runs have different device IDs",
        };
  }
  if (!da.alias || !db.alias) {
    return {
      same: false,
      by: "none",
      reason: `${!da.alias ? "the first" : "the second"} run records no device, so it can't be placed`,
    };
  }
  for (const field of ["alias", "class", "hardware"]) {
    if (da[field] !== undefined && db[field] !== undefined) {
      if (da[field] !== db[field]) {
        return {
          same: false,
          by: "alias",
          reason: `the two runs differ in the device's ${field}`,
        };
      }
    }
  }
  return { same: true, by: "alias" };
}

const deviceLabel = (d) => d.alias ?? (d.id ? d.id.slice(0, 8) : "unknown");

// ------------------------------------------------------------------- compare

/** The configuration a run's cells are read for: "candidate" or "baseline". */
function configOf(summary, which) {
  const config = summary[which];
  if (!config) {
    throw new DynoError(
      "problem",
      `run ${summary.id} records no ${which} configuration (--config ${which === "candidate" ? "baseline" : "candidate"}?)`,
    );
  }
  return config;
}

/** The cells of one configuration, by scene and scenario. */
function cellsOf(summary, config) {
  const cells = new Map();
  for (const cell of currentGpuTimerSummary(summary).scenes ?? []) {
    if (cell.config === config) {
      cells.set(`${cell.scene}|${cell.scenario ?? "cold-orbit"}`, cell);
    }
  }
  return cells;
}

/** The half-width of a median's 95 percent interval, as a share of the median. */
function noiseShare(values) {
  const s = summarize(values);
  return s && s.median > 0 ? (s.high - s.low) / 2 / s.median : null;
}

const finite = (values) =>
  (values ?? []).filter((x) => typeof x === "number" && Number.isFinite(x));

/**
 * One metric in one scene, between two runs: its verdict, ratio (second over
 * first), the ratio's interval and each run's noise share.
 */
export function judge(first, second, { minChange = MIN_CHANGE } = {}) {
  const a = finite(first);
  const b = finite(second);
  const noise = { first: round(noiseShare(a)), second: round(noiseShare(b)) };
  const cant = (reason, extra = {}) => ({
    verdict: "cant-tell",
    reason,
    noise,
    ...extra,
  });
  if (a.length < MIN_REPS || b.length < MIN_REPS) {
    return cant(
      `fewer than ${MIN_REPS} repetitions (${a.length} and ${b.length}): too few to tell noise from a change`,
    );
  }
  if (!(median(a) > 0)) {
    return cant("the first run's median is zero, so there is no ratio");
  }
  const r = ratio(a, b);
  if (!r || !Number.isFinite(r.value)) {
    return cant("no ratio");
  }
  const found = {
    ratio: round(r.value),
    interval: [round(r.low), round(r.high)],
    noise,
  };
  if (!r.separated) {
    return cant("the interval spans 1: the runs' noise covers the difference", {
      ...found,
    });
  }
  if (Math.abs(r.value - 1) < minChange) {
    return cant(
      `the change is under ${share(minChange)}, too small to call`,
      found,
    );
  }
  return { verdict: r.value > 1 ? "slower" : "faster", ...found };
}

/** A metric's verdict over its scenes: faster, slower, mixed or can't tell. */
function metricVerdict(cells) {
  const count = (v) => cells.filter((c) => c.verdict === v).length;
  const faster = count("faster");
  const slower = count("slower");
  const verdict =
    faster && slower ? "mixed" : slower ? "slower" : faster ? "faster" : "cant-tell";
  const ratios = cells.map((c) => c.ratio).filter((x) => x > 0);
  const noises = cells
    .map((c) => Math.max(c.noise.first ?? 0, c.noise.second ?? 0))
    .filter((x) => x > 0);
  return {
    verdict,
    scenes: { faster, slower, cant_tell: count("cant-tell") },
    ...(ratios.length
      ? {
          geomean: round(
            Math.exp(ratios.reduce((s, x) => s + Math.log(x), 0) / ratios.length),
          ),
        }
      : {}),
    noise: round(median(noises)),
  };
}

/** The metric names a command asks for; a name outside the list is a usage error. */
function metricsFrom(text) {
  if (text === undefined) {
    return ALERT_METRICS;
  }
  const names = String(text).split(",").filter(Boolean);
  const unknown = names.filter((n) => !ALERT_METRICS.includes(n));
  if (!names.length || unknown.length) {
    throw new DynoError(
      "usage",
      `${unknown.join(", ") || "no metric"}: metrics with a verdict are ${ALERT_METRICS.join(", ")} (lower is better for each)`,
    );
  }
  return names;
}

function fraction(text, name, fallback) {
  if (text === undefined) {
    return fallback;
  }
  const n = Number(text);
  if (!(n >= 0 && n < 1)) {
    throw new DynoError("usage", `--${name}: a fraction from 0 to 1, not "${text}"`);
  }
  return n;
}

/** The device as printed: its raw hardware string only with --values. */
function shownDevice(summary, values) {
  const { hardware, ...rest } = deviceOf(summary);
  return values && hardware !== undefined ? { ...rest, hardware } : rest;
}

/** The quiet bars a run's summary says were loosened. */
function loosenedBars(summary) {
  return Object.entries(summary.quietBars ?? {})
    .filter(([, bar]) => bar?.loosened)
    .map(([name]) => name);
}

/** Notes about how far to trust a pair of runs. */
function runNotes(summary, which) {
  const notes = [];
  const v = summary.validity ?? {};
  if (v.invalid) {
    notes.push(`${which} run has ${v.invalid} invalid repetition group(s)`);
  } else if (v.warning) {
    notes.push(
      `${which} run has ${v.warning} warning(s): measure again on a quiet machine before relying on it`,
    );
  }
  const loosened = loosenedBars(summary);
  if (loosened.length) {
    notes.push(
      `${which} run was measured on a busy machine (loosened bars: ${loosened.join(", ")}): read it as noisier`,
    );
  }
  return notes;
}

/**
 * `dyno analysis compare <first> <second>`: the second run against the first,
 * a verdict per metric, with noise estimates. Refuses runs from different
 * devices (DynoError "refused").
 */
export function compareRuns({ first: idA, second: idB, opts = {}, env, fake }) {
  const a = summaryOf(idA, { env, fake });
  const b = summaryOf(idB, { env, fake });
  const device = sameDevice(a, b);
  if (!device.same) {
    throw new DynoError(
      "refused",
      `refused: ${idA} and ${idB} are from different devices (${deviceLabel(deviceOf(a))} and ${deviceLabel(deviceOf(b))}): ${device.reason}. Timing on two devices says nothing about the engine; compare runs from one device`,
      {
        first: { run: idA, device: shownDevice(a, opts.values) },
        second: { run: idB, device: shownDevice(b, opts.values) },
      },
    );
  }
  const which = opts.config ?? "candidate";
  if (which !== "candidate" && which !== "baseline") {
    throw new DynoError("usage", `--config: candidate or baseline, not "${which}"`);
  }
  const minChange = fraction(opts["min-change"], "min-change", MIN_CHANGE);
  const metrics = metricsFrom(opts.metric);
  const configA = fake ? "2.0" : configOf(a, which);
  const configB = fake ? "2.0" : configOf(b, which);
  const cellsA = cellsOf(a, configA);
  const cellsB = cellsOf(b, configB);
  const common = [...cellsA.keys()].filter(
    (k) => cellsB.has(k) && (!opts.scene || k.split("|")[0] === opts.scene),
  );
  if (!common.length) {
    throw new DynoError(
      "problem",
      `no scene was measured in both runs for the ${which} configuration${opts.scene ? ` (--scene ${opts.scene})` : ""}`,
      { first_configuration: configA, second_configuration: configB },
    );
  }
  const results = [];
  for (const metric of metrics) {
    const cells = [];
    for (const key of common) {
      const x = cellsA.get(key).metrics?.[metric];
      const y = cellsB.get(key).metrics?.[metric];
      if (!x || !y) {
        continue;
      }
      const [scene, scenario] = key.split("|");
      const judged = judge(x.values, y.values, { minChange });
      cells.push({
        scene,
        scenario,
        ...judged,
        ...(opts.values
          ? { medians: { first: x.median ?? null, second: y.median ?? null } }
          : {}),
      });
    }
    if (cells.length) {
      results.push({ metric, ...metricVerdict(cells), cells });
    }
  }
  const notes = [
    ...(device.by === "alias"
      ? [
          "same device by alias, class and hardware: a run without a device ID can't tell two identical machines apart",
        ]
      : []),
    ...(a.configKey && b.configKey && a.configKey !== b.configKey
      ? [
          "the two runs' configurations differ (browser, driver or settings): a difference may come from them rather than the engine",
        ]
      : []),
    ...runNotes(a, "first"),
    ...runNotes(b, "second"),
  ];
  const loosenedA = loosenedBars(a);
  const loosenedB = loosenedBars(b);
  const busy = loosenedA.length > 0 || loosenedB.length > 0;
  const trust = {
    loosened_bars: [...new Set([...loosenedA, ...loosenedB])],
    by_run: { first: loosenedA, second: loosenedB },
  };
  const sentence = (m) => {
    const word = m.verdict === "cant-tell" ? "can't tell" : m.verdict;
    const size = m.geomean ? `${percent(m.geomean - 1)}, ` : "";
    const total = m.scenes.faster + m.scenes.slower + m.scenes.cant_tell;
    return `${m.metric}: ${word}${busy ? " (busy machine)" : ""} (${size}noise ±${share(m.noise ?? 0)}) in ${total} scene(s): ${m.scenes.faster} faster, ${m.scenes.slower} slower, ${m.scenes.cant_tell} can't tell`;
  };
  return {
    first: identity(a, idA),
    second: identity(b, idB),
    device: { ...shownDevice(a, opts.values), same_by: device.by },
    configuration: { which, first: configA, second: configB },
    min_change: minChange,
    metrics: results,
    notes,
    trust,
    caveat: CAVEAT,
    values_included: Boolean(opts.values),
    lines: [
      `${idA} -> ${idB}, on ${deviceLabel(deviceOf(a))} (${which} configuration)`,
      ...results.map(sentence),
      ...notes.map((n) => `note: ${n}`),
      CAVEAT,
    ],
  };
}

// --------------------------------------------------------------------- trend

/** Change points of one series, with the runs either side and noise. */
function analyzeSeries(points, { minChange }) {
  const values = points.map((p) => p.median);
  const base = {
    runs: points.map((p) => ({
      run: p.run.id,
      date: p.run.date,
      commit: p.run.commit,
      noise: round(noiseShare(p.values)),
    })),
    noise: round(spread(values)),
  };
  if (points.length < MIN_RUNS) {
    return {
      ...base,
      status: "too-few-runs",
      note: `${points.length} run(s): at least ${MIN_RUNS} are needed to look for a change, so can't tell`,
      change_points: [],
      below_threshold: 0,
    };
  }
  const cps = changePoints(values);
  const bounds = [0, ...cps.map((c) => c.index), values.length];
  const found = [];
  let below = 0;
  cps.forEach((cp, k) => {
    const before = values.slice(bounds[k], cp.index);
    const after = values.slice(cp.index, bounds[k + 2]);
    const r = ratio(before, after);
    if (!r || !Number.isFinite(r.value) || Math.abs(r.value - 1) < minChange) {
      below++;
      return;
    }
    const last = points[cp.index - 1].run;
    const next = points[cp.index].run;
    const at = (run) => ({
      run: run.id,
      commit: run.commit,
      date: run.date,
      ...(run.subject ? { subject: run.subject } : {}),
    });
    found.push({
      verdict: r.value > 1 ? "slower" : "faster",
      change: round(r.value),
      interval: [round(r.low), round(r.high)],
      p: round(cp.p),
      separated: Boolean(r.separated),
      before: { runs: before.length, noise: round(spread(before)) },
      after: { runs: after.length, noise: round(spread(after)) },
      from: at(last),
      to: at(next),
    });
  });
  return {
    ...base,
    status: "analyzed",
    change_points: found,
    below_threshold: below,
  };
}

/** A robust relative spread of a series' medians: 1.4826 × MAD over the median. */
function spread(values) {
  const m = median(values);
  if (!(m > 0) || values.length < 2) {
    return null;
  }
  return (1.4826 * median(values.map((x) => Math.abs(x - m)))) / m;
}

/**
 * `dyno analysis trend <metric>`: the runs of each series (device, scene and
 * scenario, setup, configuration family) and where its change points are.
 */
export function trendOf({ metric, opts = {}, env, fake }) {
  if (!ALERT_METRICS.includes(metric)) {
    throw new DynoError(
      "usage",
      `${metric}: metrics with a trend are ${ALERT_METRICS.join(", ")} (lower is better for each)`,
    );
  }
  const purpose = fake ? "all" : (opts.purpose ?? "baseline");
  if (!["baseline", "dev", "all"].includes(purpose)) {
    throw new DynoError("usage", `--purpose: baseline, dev or all, not "${purpose}"`);
  }
  const minChange = fraction(opts["min-change"], "min-change", MIN_CHANGE);
  const limit = opts.limit === undefined ? 100 : Number(opts.limit);
  if (!Number.isInteger(limit) || limit < 1) {
    throw new DynoError("usage", `--limit: a whole number of runs, not "${opts.limit}"`);
  }
  const considered = runsIn({ env, fake })
    .filter((s) => purpose === "all" || (s.purpose ?? "baseline") === purpose)
    .sort((x, y) => String(x.date).localeCompare(String(y.date)));
  const series = new Map();
  let skipped = 0;
  for (const stored of considered) {
    const device = deviceOf(stored);
    // A sweep's cells share a setup: it isn't a series point.
    if (stored.sweep || (!device.id && !device.alias)) {
      skipped++;
      continue;
    }
    if (
      opts.device &&
      opts.device !== device.alias &&
      !(device.id && device.id.startsWith(opts.device))
    ) {
      continue;
    }
    const summary = currentGpuTimerSummary(stored);
    for (const cell of summary.scenes ?? []) {
      const m = cell.metrics?.[metric];
      if (!m || !Number.isFinite(m.median)) {
        continue;
      }
      const scene =
        cell.scenario && cell.scenario !== "cold-orbit"
          ? `${cell.scene}|${cell.scenario}`
          : cell.scene;
      const setup = setupOf(cell.config);
      if (opts.scene && cell.scene !== opts.scene && scene !== opts.scene) {
        continue;
      }
      if (opts.config && setup !== opts.config) {
        continue;
      }
      const key = [device.id ?? `alias:${device.alias}`, scene, setup, stored.seriesKey ?? ""].join("\u0000");
      if (!series.has(key)) {
        series.set(key, { device, scene, setup, seriesKey: stored.seriesKey, points: [] });
      }
      series.get(key).points.push({
        run: stored,
        median: m.median,
        values: finite(m.values),
      });
    }
  }
  const out = [...series.values()].map((entry) => {
    const points = entry.points.slice(-limit);
    const analysis = analyzeSeries(points, { minChange });
    const flagged = points.filter(
      (p) => p.run.validity?.warning || p.run.validity?.invalid,
    ).length;
    const busy = points.filter((p) => loosenedBars(p.run).length).length;
    return {
      device: {
        ...(entry.device.id ? { id: entry.device.id } : {}),
        ...(entry.device.alias ? { alias: entry.device.alias } : {}),
        ...(entry.device.class ? { class: entry.device.class } : {}),
      },
      scene: entry.scene,
      setup: entry.setup,
      ...(entry.seriesKey ? { series_key: entry.seriesKey } : {}),
      ...analysis,
      trust: { runs_with_warnings: flagged, runs_on_busy_machine: busy },
      ...(opts.values
        ? { medians: points.map((p) => p.median) }
        : {}),
    };
  });
  const changes = out.reduce((n, s) => n + s.change_points.length, 0);
  const lines = [
    `${metric}: ${out.length} series from ${considered.length} ${purpose === "all" ? "" : `${purpose} `}run(s); ${changes} change point(s)`,
  ];
  for (const s of out) {
    lines.push(
      `  ${deviceLabel(s.device)} · ${s.scene} · ${s.setup}: ${s.runs.length} run(s), noise ±${share(s.noise ?? 0)}${s.status === "too-few-runs" ? ` (${s.note})` : ""}`,
    );
    if (s.trust.runs_with_warnings || s.trust.runs_on_busy_machine) {
      lines.push(
        `    note: ${s.trust.runs_with_warnings} run(s) with validity warnings and ${s.trust.runs_on_busy_machine} measured on a busy machine (loosened quiet bars) are in this series: read its change points as noisier`,
      );
    }
    for (const c of s.change_points) {
      lines.push(
        `    ${c.verdict} ${percent(c.change - 1)} between ${c.from.commit?.slice(0, 7)} and ${c.to.commit?.slice(0, 7)} (p ${c.p}${c.separated ? "" : "; interval spans 1"}; interval ${c.interval[0]} to ${c.interval[1]})`,
      );
    }
  }
  lines.push(CAVEAT);
  return {
    metric,
    purpose,
    min_change: minChange,
    runs_considered: considered.length,
    skipped_runs: skipped,
    series: out,
    change_points: changes,
    caveat: CAVEAT,
    values_included: Boolean(opts.values),
    lines,
  };
}
