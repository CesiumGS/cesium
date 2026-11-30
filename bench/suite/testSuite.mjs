// A test suite's wall time (CS-1494): how long one Vitest project, or the
// full suite, takes to run at a commit, measured as any other Dyno run
// (`dyno suite tests`, `dyno measure start tests`). The run goes through
// the same run lock, quiet rule and results store as the others; its
// metric is `suiteMs`, the wall time from starting Vitest to its exit.
//
// Targets: a project of test/projects.ts (`unit`, `unit-isolated`,
// `integration`) or `full`, `npm test`'s whole suite (the three projects,
// the data tests left out unless FRAMES_DATA is set, as `npm test` does).
// Configurations: the working tree (`tree`), or commits (`--commits a,b`),
// each run in a snapshot worktree of its own (bench/snapshot.mjs), so the
// comparison runs each commit's own tests and code. Repetitions alternate
// the configurations, as the other runs do, so drift spreads across them.
//
// What it does not do: build. A commit's tests that read build output fail
// there, and the run counts them (`testsFailed`, and a warning in the
// repetition's validity) instead of timing a broken suite as a good one.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";

/** Vitest's project names, as test/projects.ts declares them. */
export const TEST_PROJECTS = ["unit", "unit-isolated", "integration"];

/** What can be measured: each project, and the whole suite. */
export const TEST_TARGETS = [...TEST_PROJECTS, "full"];

/** The scene id and title a target's runs carry. */
export const targetScene = (target) => ({
  scene: `tests-${target}`,
  sceneTitle:
    target === "full"
      ? "The full suite (npm test)"
      : `The ${target} Vitest project`,
});

/** The metrics a test-suite run records (also in report.mjs's METRICS). */
export const TEST_SUITE_METRICS = [
  "suiteMs",
  "testFiles",
  "testCount",
  "testsFailed",
];

/**
 * The targets named by `--targets a,b` (default: unit and the full suite),
 * checked against TEST_TARGETS. Throws a message naming the choices.
 */
export function parseTargets(text) {
  if (text === undefined) {
    return ["unit", "full"];
  }
  const names = String(text)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const bad = names.find((t) => !TEST_TARGETS.includes(t));
  if (bad !== undefined || !names.length) {
    throw new Error(
      `--targets: ${TEST_TARGETS.join(", ")} (comma separated), not "${text}"`,
    );
  }
  return [...new Set(names)];
}

/**
 * The command that runs one target: `nice -n <nice>` Vitest with its
 * workers capped and its JSON report written to `outputFile`. AGENTS.md's
 * "Testing cadence" asks for nice 5 and a worker cap, so the measurement
 * runs the way the suite is run in practice, and records both.
 */
export function vitestCommand({ target, workers, nice, outputFile }) {
  if (!TEST_TARGETS.includes(target)) {
    throw new Error(`unknown target ${target}`);
  }
  const project = target === "full" ? [] : ["--project", target];
  const vitest = [
    "npx",
    "vitest",
    "run",
    ...project,
    `--maxWorkers=${workers}`,
    "--reporter=json",
    `--outputFile=${outputFile}`,
  ];
  return nice > 0
    ? { file: "nice", args: ["-n", String(nice), ...vitest] }
    : { file: vitest[0], args: vitest.slice(1) };
}

/**
 * What a Vitest JSON report says: the files and tests it ran and how many
 * failed, and the slowest files (a file's own duration, not the wall
 * time). Undefined when the text isn't a report.
 */
export function analyzeVitestReport(text, { slowest = 5 } = {}) {
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!report || !Array.isArray(report.testResults)) {
    return undefined;
  }
  const files = report.testResults.map((file) => ({
    file: String(file.name ?? "")
      .replace(/\\/g, "/")
      .replace(/^.*?\/((?:test|packages|scripts|bench|handbook)\/)/, "$1"),
    ms: Math.max(0, Math.round((file.endTime ?? 0) - (file.startTime ?? 0))),
    failed: file.status === "failed",
  }));
  return {
    files: files.length,
    tests: Number(report.numTotalTests ?? 0),
    failed: Number(report.numFailedTests ?? 0),
    failedFiles: files.filter((f) => f.failed).map((f) => f.file),
    slowest: [...files]
      .sort((a, b) => b.ms - a.ms || (a.file < b.file ? -1 : 1))
      .slice(0, slowest),
  };
}

/**
 * Runs Vitest as `command` says in `cwd`, returns { code, wallMs, report }.
 * The wall time is the whole process's, startup included: what a person
 * waits for. Replaced in tests.
 */
export function runVitest({ command, cwd, outputFile, env = process.env }) {
  return new Promise((resolve) => {
    const started = performance.now();
    const child = spawn(command.file, command.args, {
      cwd,
      env,
      stdio: ["ignore", "ignore", "ignore"],
    });
    const end = (code) => {
      const wallMs = performance.now() - started;
      let report;
      try {
        report = readFileSync(outputFile, "utf8");
      } catch {
        report = undefined;
      }
      resolve({ code: code ?? 1, wallMs, report });
    };
    child.on("error", () => end(1));
    child.on("exit", (code) => end(code));
  });
}

/** Whether a repetition's numbers can be trusted, and why not. */
export function repetitionValidity({ code, analysis, failedBefore }) {
  const reasons = [];
  if (!analysis) {
    reasons.push(`Vitest wrote no report (exit ${code})`);
    return { verdict: "invalid", reasons };
  }
  if (analysis.failed > 0) {
    reasons.push(
      `${analysis.failed} test${analysis.failed === 1 ? "" : "s"} failed in ${analysis.failedFiles.length} file${analysis.failedFiles.length === 1 ? "" : "s"}`,
    );
  } else if (code !== 0) {
    reasons.push(`Vitest exited ${code} with no failed test`);
  }
  if (failedBefore !== undefined && analysis.failed !== failedBefore) {
    reasons.push(
      `the failed count changed between repetitions (${failedBefore}, then ${analysis.failed})`,
    );
  }
  return { verdict: reasons.length ? "warning" : "valid", reasons };
}

/**
 * Measures `targets` in each of `configs` ({ id, root }), `reps` times,
 * alternating the configurations (and, within one, the targets) in each
 * repetition. Returns the run records, one per target, configuration and
 * repetition. `run` and `workDir` are for tests.
 */
export async function measureTestSuite({
  configs,
  targets,
  reps,
  workers,
  nice,
  log = () => {},
  run = runVitest,
  workDir = mkdtempSync(join(tmpdir(), "dyno-tests-")),
  env = process.env,
}) {
  const runs = [];
  const firstFailed = new Map();
  try {
    for (let rep = 0; rep < reps; rep++) {
      // Within a repetition the configurations swap places every other
      // repetition, so neither always runs first, just after the other.
      const order = rep % 2 === 0 ? configs : [...configs].reverse();
      for (const target of targets) {
        for (const config of order) {
          const outputFile = join(
            workDir,
            `${config.id}-${target}-${rep}.json`,
          );
          const command = vitestCommand({
            target,
            workers,
            nice,
            outputFile,
          });
          log(`${target} in ${config.id}, repetition ${rep + 1} of ${reps}`);
          const result = await run({
            command,
            cwd: config.root,
            outputFile,
            env,
          });
          const analysis = result.report
            ? analyzeVitestReport(result.report)
            : undefined;
          const key = `${config.id}|${target}`;
          const validity = repetitionValidity({
            code: result.code,
            analysis,
            failedBefore: firstFailed.get(key),
          });
          if (analysis && !firstFailed.has(key)) {
            firstFailed.set(key, analysis.failed);
          }
          const ok = Boolean(analysis);
          runs.push({
            ...targetScene(target),
            scenario: "vitest-run",
            config: config.id,
            rep,
            motionSeconds: 0,
            metrics: {
              status: ok ? "ok" : "failed",
              ...(ok
                ? {
                    suiteMs: Math.round(result.wallMs),
                    testFiles: analysis.files,
                    testCount: analysis.tests,
                    testsFailed: analysis.failed,
                  }
                : {}),
            },
            validity,
            tests: {
              target,
              workers,
              nice,
              exitCode: result.code,
              ...(analysis
                ? {
                    slowest: analysis.slowest,
                    failedFiles: analysis.failedFiles,
                  }
                : {}),
            },
          });
        }
      }
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  return runs;
}
