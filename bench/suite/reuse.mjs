// Reusing stored runs of engines that can't change (docs/design/benchmark-suite.md, r39).
//
// A release, a commit, or the working tree frozen at a commit measures the
// same on the same machine with the same method and data, so a comparison
// against it needn't rerun all of its repetitions. A run reuses stored
// repetitions of an engine (never the candidate's) when it finds enough
// of them with the same keys:
//
//   device   the device (its ID), its hardware (a memory or GPU upgrade
//            starts fresh baselines) and its configuration (OS, browser and
//            its flags, GPU driver and clocks, viewport, power plan, where
//            the pages were served from), with the same power source
//            before the run (reuseKey; devices.mjs)
//   method   the harness that measures (the suite page and its script, the
//            CLI, telemetry and the build), from the frozen tree
//   engine   the build (version and integrity, or commit) and its settings
//   scene    the scene, scenario, render settings and the scene's datasets
//
// and then runs one calibration repetition: if it lands within the stored
// spread (drift: thermals, a background update, the network) the stored
// repetitions join it, else every repetition runs fresh.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { powerSource } from "./devices.mjs";
import { parseRunId } from "./identity.mjs";
import { unionFiles } from "./storage/runs.mjs";

const hash = (value) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex")
    .slice(0, 16);

/**
 * The device ID, its hardware key and its configuration key (CS-733),
 * replacing the old machine key that mixed hardware, software and power. A
 * hardware change (a memory upgrade, a new GPU) changes the key, so earlier
 * baselines aren't reused (the owner, 2026-11-25). A run with no enrolled
 * device has no ID, so its hardware key alone stands for the device (not
 * counted twice), and reuse still works before `dyno device enroll`. The
 * power source is not in the key: stored runs are filtered by the same one
 * (`storedRuns`).
 */
export function reuseKey({ device, configuration }) {
  return hash({
    device: device.id ?? "unenrolled",
    hardware: device.hardwareKey,
    config: configuration.configKey,
  });
}

/** Files whose changes change what a measurement means. */
const METHOD_FILES = [
  "bench/suite/suite.html",
  "bench/suite/suite.ts",
  "bench/suite/commands/suite.mjs",
  "bench/suite/telemetry.mjs",
  "bench/suite/frozen.mjs",
  "vite.config.ts",
];

/** The measuring harness in `root` (the frozen tree's harness root). */
export function methodKey(root) {
  return hash(
    METHOD_FILES.map((f) =>
      existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : "",
    ).join("\0"),
  );
}

/**
 * An engine's build and settings, without its name (the working tree is
 * named by its branch, which says nothing about its code).
 */
export function engineKey(config) {
  const settings = { ...config };
  delete settings.id;
  delete settings.page;
  const build = { ...config.source };
  delete build.ref;
  return hash({ ...settings, source: build });
}

/** Whether `config` builds the same code every time (reusable). */
export const immutable = (config) =>
  config.source?.kind === "release" || config.source?.sha !== undefined;

/** The scene as measured: scene, scenario, render settings, its data. */
export function sceneKey(spec) {
  // Not what describes or files the scene (title, areas, catalog group).
  const scene = { ...spec.scene };
  delete scene.title;
  delete scene.areas;
  delete scene.group;
  return hash({
    scene,
    scenario: spec.scenario,
    render: spec.render,
    datasets: spec.datasets,
  });
}

/**
 * Stored runs, indexed once per invocation: the newest first, from result
 * files no older than `days` with the same reuse key, power source before
 * the run (`power`, undefined when not recorded) and method. Runs stored
 * before CS-733 have no reuse key, so they don't match: one full baseline
 * per scene, then reuse resumes.
 */
export function storedRuns(directory, { reuseKey: key, power, method, days }) {
  const since = Date.now() - days * 86400e3;
  const out = [];
  // The legacy folder's runs and the store's (storage/runs.mjs).
  for (const [name, path] of unionFiles(directory)) {
    // A run's file: <stamp>.json, or <stamp>-<machine>.json since CS-390.
    const parsed = parseRunId(name);
    if (!parsed) {
      continue;
    }
    const date = parsed.date.getTime();
    if (!(date >= since)) {
      continue;
    }
    let results;
    try {
      results = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      continue;
    }
    if (
      results.reuse?.reuseKey !== key ||
      results.reuse?.method !== method ||
      powerSource(results.environment) !== power
    ) {
      continue;
    }
    const engines = new Map(
      (results.configs ?? []).map((c) => [c.id, c.engineKey]),
    );
    for (const run of results.runs ?? []) {
      if (
        run.sceneKey &&
        !run.reused &&
        run.metrics?.status === "ok" &&
        run.validity?.verdict === "valid" &&
        engines.has(run.config)
      ) {
        out.push({
          file: name.replace(/\.json$/, ""),
          date,
          engineKey: engines.get(run.config),
          run,
        });
      }
    }
  }
  return out.sort((a, b) => b.date - a.date);
}

/** Stored repetitions of one engine on one scene, the newest first. */
export function findStored(index, engine, scene, limit) {
  return index
    .filter((s) => s.engineKey === engine && s.run.sceneKey === scene)
    .slice(0, limit);
}

/**
 * Whether a fresh repetition drifted from stored ones: CPU per frame
 * where the scenario moves (the machine's state, not the network's), else
 * time to settle, with a wider band (the network).
 */
export function drift(fresh, stored) {
  const key = fresh.metrics.cpuP50 !== undefined ? "cpuP50" : "settleMs";
  const relative = key === "cpuP50" ? 0.1 : 0.25;
  const values = stored
    .map((s) => s.run.metrics[key])
    .filter((v) => Number.isFinite(v));
  const value = fresh.metrics[key];
  if (!values.length || !Number.isFinite(value)) {
    return { key, drifted: true, value, reason: "nothing to compare" };
  }
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(
    values.reduce((a, b) => a + (b - mean) ** 2, 0) /
      Math.max(1, values.length - 1),
  );
  const band = Math.max(relative * mean, 3 * sd);
  return {
    key,
    value,
    mean,
    band,
    drifted: Math.abs(value - mean) > band,
  };
}
