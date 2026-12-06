// Results in the results store (CS-721): `dyno result list` and `dyno result
// show <result-id>`. A result's measured values (per-repetition numbers,
// medians and intervals) appear only with --values: they carry machine
// details, and what a pull request or an issue may quote is the verdict,
// never the values. (CS-1748: the command line says "result", with the
// result ID that names the measurement's outcome, which is the run's ID: the
// JSON keeps `run` and `id`, and adds `result` and `result_id` beside them.)
// A result names the machine that controlled the measurement and the one
// measured (`controller`, `target_machine`: opaque strings Dyno chooses), says
// how long it is kept (`retention`, storage/retention.mjs) and, once pruned,
// is reported as pruned with its date.
// Every run has a classification label (CS-737, storage/classification.mjs):
// `show` prints it, `label` changes it as an event (the run's files stay as
// they were), and `fetch` copies one of a run's files out of the store and
// refuses a place its label doesn't allow.
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import process from "node:process";
import { DynoError } from "./dispatch.mjs";
import { listMeasurements, storeDirectory } from "./measure.mjs";
import {
  ClassificationError,
  gitWorkTreeOf,
  labelOf,
  mayEnterGitTree,
  relabelRun,
  storeDefault,
} from "../storage/classification.mjs";
import {
  RetentionError,
  describeRetention,
  prunedRecord,
  retentionPolicy,
} from "../storage/retention.mjs";
import { findRunAsset, findRunFile, unionFiles } from "../storage/runs.mjs";

const resultsDirectory = (env) =>
  env.BENCH_RESULTS ?? join(homedir(), ".cesium-bench", "results");

/** An opaque machine string a record may carry: a short word, else none. */
const MACHINE_STRING = /^[\w.@+-]{1,64}$/;
const machineString = (value) =>
  typeof value === "string" && MACHINE_STRING.test(value) ? value : undefined;

/** The days a result is kept, for `prunable_after`. */
const DAY_MS = 86400000;

/**
 * What a result is, without its values. `controller` is the machine that
 * drove the measurement and `target_machine` the machine measured: opaque
 * strings Dyno chooses, never a host name. Today one machine does both, so
 * both are its alias (`machine`); a record that names them says so, and one
 * that names no machine says "unknown".
 */
export function identity(summary, id) {
  const machine = machineString(summary.machine);
  return {
    id: summary.id ?? id,
    result_id: summary.id ?? id,
    date: summary.date,
    purpose: summary.purpose,
    ...(summary.item ? { item: summary.item } : {}),
    ...(summary.study ? { study: summary.study } : {}),
    ...(summary.machine ? { machine: summary.machine } : {}),
    controller: machineString(summary.controller) ?? machine ?? "unknown",
    target_machine:
      machineString(summary.target_machine) ?? machine ?? "unknown",
    commit: summary.commit,
    branch: summary.branch,
    baseline: summary.baseline,
    candidate: summary.candidate,
    validity: summary.validity,
    tags: summary.tags ?? [],
    ...(summary.quietBars ? { quiet_bars: summary.quietBars } : {}),
  };
}

/**
 * A scorecard's verdict without its per-scene numbers: pass, marginal or
 * fail, how the primary metric moved (a geometric mean of ratios, with its
 * scene counts), and which guardrails broke where.
 */
function verdictOf(card) {
  if (!card) {
    return null;
  }
  const metric = (m) => ({
    metric: m.metric ?? m.key ?? m.label,
    label: m.label,
    geomean: m.geomean ?? null,
    better: m.better,
    worse: m.worse,
    broken: m.broken ?? [],
  });
  return {
    verdict: card.verdict,
    baseline: card.baseline,
    candidate: card.candidate,
    primary: { ...metric(card.primary), moved: card.primary.moved },
    guardrails: (card.guardrails ?? []).map(metric),
  };
}

/**
 * The store's run summaries (`*.summary.json`, the only files opened: never a
 * run's full record), oldest name first: { id, file, summary } or, for one
 * that isn't valid JSON, { id, file, problem }.
 */
export function summariesIn(directory) {
  // The legacy folder's and the store's (storage/runs.mjs).
  return [
    ...unionFiles(directory, { filter: (f) => f.endsWith(".summary.json") }),
  ]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([file, path]) => {
      const id = file.replace(/\.summary\.json$/, "");
      try {
        return {
          id,
          file,
          summary: JSON.parse(readFileSync(path, "utf8")),
        };
      } catch {
        return { id, file, problem: "its summary is not valid JSON" };
      }
    });
}

/** The store's runs, newest first. */
export function listResults({ env = process.env, fake = false, limit = 20 }) {
  if (fake) {
    const runs = listMeasurements(storeDirectory({ env, fake: true }))
      .filter((m) => m.result)
      .reverse()
      .slice(0, limit)
      .map((m) => ({
        id: m.result.run_id,
        result_id: m.result.run_id,
        controller: "fake",
        target_machine: "fake",
        date: m.finished,
        purpose: "dev",
        measurement: m.handle,
        verdict: m.result.verdict,
      }));
    return { directory: "fake", runs };
  }
  const directory = resultsDirectory(env);
  const runs = summariesIn(directory)
    .reverse()
    .slice(0, limit)
    .map((e) => (e.summary ? identity(e.summary, e.id) : { id: e.id, problem: e.problem }));
  return { directory, runs };
}

/**
 * How long this result is kept, from the store's retention rule: the rule in
 * words, the reasons that always keep a result and, with a time limit, the
 * date after which it may be pruned unless one of them holds. A malformed
 * rule file is reported, never read as a rule that prunes less or more.
 */
export function retentionOf({ date, env }) {
  let policy;
  try {
    policy = retentionPolicy(env);
  } catch (error) {
    if (error instanceof RetentionError) {
      return { problem: error.message };
    }
    throw error;
  }
  const start = Date.parse(date ?? "");
  return {
    ...describeRetention(policy),
    prunable_after:
      policy.keep_days !== null && !Number.isNaN(start)
        ? new Date(start + policy.keep_days * DAY_MS).toISOString()
        : null,
  };
}

/** What `show` says about a result that was pruned: nothing else is left. */
function prunedResult({ id, record, values, env }) {
  return {
    run: { id, result_id: id },
    result: { id, result_id: id },
    status: "pruned",
    pruned: record,
    retention: retentionOf({ env }),
    values_included: values,
  };
}

/**
 * One result: its identity, validity and scorecard (the verdict), how long
 * it is kept (`retention`), and with `values` each scene's measured metrics.
 * A result that was pruned has no more than its identity: `status` is
 * `pruned` and `pruned` says when and why.
 */
export function showResult({
  id,
  values = false,
  env = process.env,
  fake = false,
}) {
  if (!/^[\w.@+-]+$/.test(id)) {
    throw new DynoError("usage", `not a result ID: ${id}`);
  }
  if (fake) {
    const m = listMeasurements(storeDirectory({ env, fake: true })).find(
      (r) => r.result?.run_id === id,
    );
    if (!m) {
      throw new DynoError("problem", `no result ${id} in the fake target`);
    }
    const metrics = Object.fromEntries(
      Object.entries(m.result.metrics).map(([name, metric]) => {
        const shown = { ...metric };
        if (!values) {
          delete shown.values;
        }
        return [name, shown];
      }),
    );
    const run = {
      id,
      result_id: id,
      date: m.finished,
      purpose: "dev",
      measurement: m.handle,
      machine: "fake",
      controller: "fake",
      target_machine: "fake",
      ...(m.quiet_bars ? { quiet_bars: m.quiet_bars } : {}),
    };
    return {
      run,
      result: run,
      status: "kept",
      retention: retentionOf({ date: m.finished, env }),
      verdict: m.result.verdict,
      label: { ...storeDefault(env), source: "default" },
      ...(m.busy_machine ? { busy_machine: m.busy_machine } : {}),
      metrics,
      values_included: values,
    };
  }
  const directory = resultsDirectory(env);
  const file = findRunFile(directory, `${id}.summary.json`);
  if (!file) {
    const record = prunedRecord({ results: directory, id });
    if (record) {
      return prunedResult({ id, record, values, env });
    }
    throw new DynoError(
      "problem",
      `no result ${id} in ${directory} or its store`,
    );
  }
  const summary = JSON.parse(readFileSync(file, "utf8"));
  const verdict = verdictOf(summary.scorecard);
  const run = identity(summary, id);
  return {
    run,
    result: run,
    status: "kept",
    retention: retentionOf({ date: run.date, env }),
    label: labelOf({ results: directory, id, fields: summary, env }),
    // A run under loosened quiet bars says so in its verdict (CS-1410).
    verdict:
      verdict && summary.busyMachine
        ? { ...verdict, busy_machine: summary.busyMachine }
        : verdict,
    ...(summary.busyMachine ? { busy_machine: summary.busyMachine } : {}),
    ...(summary.budgetCheck ? { budget_check: summary.budgetCheck } : {}),
    ...(values ? { scorecard: summary.scorecard ?? null } : {}),
    scenes: (summary.scenes ?? []).map((s) => ({
      scene: s.scene,
      scenario: s.scenario,
      config: s.config,
      warnings: s.warnings,
      ...(values
        ? { metrics: s.metrics }
        : { metrics: Object.keys(s.metrics ?? {}) }),
    })),
    values_included: values,
    report: file.replace(/\.summary\.json$/, ".html"),
  };
}

/** A run's summary, or a problem naming the run. */
function summaryOf(directory, id) {
  if (!/^[\w.@+-]+$/.test(id)) {
    throw new DynoError("usage", `not a result ID: ${id}`);
  }
  const file = findRunFile(directory, `${id}.summary.json`);
  if (!file) {
    throw new DynoError(
      "problem",
      `no result ${id} in ${directory} or its store`,
    );
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * `dyno result label <run-id> [--classification x] [--destination y]`: a
 * relabel, written as an event from this device. The run's files don't
 * change. Without `classification` and `destination` it only reads.
 */
export function labelResult({
  id,
  classification,
  destination,
  reason,
  env = process.env,
  fake = false,
}) {
  if (fake) {
    throw new DynoError("refused", "the fake target has no store to relabel in");
  }
  const directory = resultsDirectory(env);
  const fields = summaryOf(directory, id);
  if (classification === undefined && destination === undefined) {
    return { run: id, label: labelOf({ results: directory, id, fields, env }) };
  }
  try {
    const { from, to } = relabelRun({
      results: directory,
      id,
      fields,
      classification,
      destination,
      reason,
      env,
    });
    return { run: id, from, label: { ...to, source: "relabel" } };
  } catch (error) {
    if (error instanceof ClassificationError) {
      throw new DynoError("usage", error.message);
    }
    throw error;
  }
}

/**
 * `dyno result fetch <run-id> <file> --to <path>`: copies one of a run's
 * files (a screenshot, a heatmap, a trace) out of the store. A file whose
 * label doesn't allow a git working tree (anything but `internal` and
 * `public`) is refused there, and nothing is written. An existing file is
 * never overwritten.
 */
export function fetchResult({
  id,
  file,
  to,
  env = process.env,
  fake = false,
}) {
  if (fake) {
    throw new DynoError("refused", "the fake target has no store to fetch from");
  }
  const directory = resultsDirectory(env);
  const fields = summaryOf(directory, id);
  const label = labelOf({ results: directory, id, fields, env });
  const asset = findRunAsset(directory, id, file);
  if (!asset) {
    throw new DynoError("problem", `result ${id} has no file named ${file}`);
  }
  let target = resolve(to);
  if (existsSync(target) && statSync(target).isDirectory()) {
    target = join(target, basename(file));
  }
  const tree = gitWorkTreeOf(dirname(target));
  if (tree && !mayEnterGitTree(label.classification)) {
    throw new DynoError(
      "refused",
      `${id} is labeled ${label.classification}: its files don't go into a git working tree (${basename(tree)}). Choose a folder outside any repository, or relabel the run first (dyno result label)`,
      { label },
    );
  }
  if (existsSync(target)) {
    throw new DynoError("refused", `${basename(target)} is already there`);
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(asset.path, target, constants.COPYFILE_EXCL);
  return { run: id, file, to: target, bytes: statSync(target).size, label };
}
