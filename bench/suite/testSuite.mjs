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
 * The configurations named by `--commits a,b` (default: the working tree,
 * `tree`), each once. Throws a message when none is named or one is named
 * twice. Two names that resolve to one commit are caught where they are
 * resolved (`addConfig`).
 */
export function parseCommits(text) {
  if (text === undefined) {
    return ["tree"];
  }
  const names =
    text === true
      ? []
      : String(text)
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean);
  if (!names.length) {
    throw new Error("--commits: tree or revisions, comma separated");
  }
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice !== undefined) {
    throw new Error(`--commits: ${twice} is named twice`);
  }
  return names;
}

/**
 * Throws when `id` is taken in `configs`: the id is the first 10 characters
 * of the commit, so two revisions of one commit, or of two that share those
 * characters, would write their repetitions under one name. Called with the
 * resolved commit before its snapshot is made or built.
 */
export function refuseTaken(configs, { id, rev }) {
  const same = configs.find((c) => c.id === id);
  if (same) {
    throw new Error(
      `--commits: ${rev} and ${same.rev} are the same commit, or share its first 10 characters (${id}); name each configuration once`,
    );
  }
}

/** Adds `config` ({ id, rev, root, … }) to `configs`, its id not taken. */
export function addConfig(configs, config) {
  refuseTaken(configs, config);
  configs.push(config);
  return configs;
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
 * The longest one repetition may take before it is killed (an hour: the
 * full suite takes 4 to 10 minutes, depending on load). A hung Vitest would
 * hold the run lock, and every measurement queued behind it, forever.
 */
export const REPETITION_TIMEOUT_MS = 60 * 60_000;

/**
 * Runs Vitest as `command` says in `cwd`, returns { code, wallMs, report,
 * timedOut }. The wall time is the whole process's, startup included: what
 * a person waits for. Vitest runs in a process group of its own; past
 * `timeoutMs` the whole group is killed (Vitest's workers with it), the
 * report is left unread and `timedOut` is true. Replaced in tests.
 */
export function runVitest({
  command,
  cwd,
  outputFile,
  env = process.env,
  timeoutMs = REPETITION_TIMEOUT_MS,
}) {
  return new Promise((resolve) => {
    const started = performance.now();
    const child = spawn(command.file, command.args, {
      cwd,
      env,
      stdio: ["ignore", "ignore", "ignore"],
      // Its own group, so a kill reaches the workers too. A SIGKILL of
      // Dyno itself skips the exit hook and leaves this group running; on
      // Windows there is no group, and only Vitest's own process is killed.
      detached: process.platform !== "win32",
    });
    let timedOut = false;
    const killGroup = () => {
      try {
        if (process.platform === "win32") {
          child.kill("SIGKILL");
        } else {
          process.kill(-child.pid, "SIGKILL");
        }
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
    }, timeoutMs);
    // A run that is interrupted leaves no Vitest behind.
    process.once("exit", killGroup);
    let ended = false;
    const end = (code) => {
      if (ended) {
        return;
      }
      ended = true;
      clearTimeout(timer);
      process.removeListener("exit", killGroup);
      const wallMs = performance.now() - started;
      let report;
      if (!timedOut) {
        try {
          report = readFileSync(outputFile, "utf8");
        } catch {
          report = undefined;
        }
      }
      resolve({ code: code ?? 1, wallMs, report, timedOut });
    };
    child.on("error", () => end(1));
    child.on("exit", (code) => end(code));
  });
}

/**
 * The command that builds a snapshot before it is timed (`--build`): the
 * packages' `dist/`, which tests read, at the run's nice. Not timed.
 */
/** The longest a snapshot's build may take before it is killed. */
export const BUILD_TIMEOUT_MS = 30 * 60_000;

/** The last `lines` lines of a failed command's output, for its message. */
export function outputTail(text, lines = 20) {
  return String(text ?? "")
    .trimEnd()
    .split("\n")
    .slice(-lines)
    .join("\n");
}

export function buildCommand({ nice }) {
  const build = ["npm", "run", "build"];
  return nice > 0
    ? { file: "nice", args: ["-n", String(nice), ...build] }
    : { file: build[0], args: build.slice(1) };
}

/**
 * Runs `body` with `lock` held and releases it however `body` ends, a throw
 * included: a lock left held keeps every measurement queued behind it
 * waiting.
 */
export async function whileLocked(lock, body) {
  try {
    return await body();
  } finally {
    lock.release();
  }
}

/** Whether a repetition's numbers can be trusted, and why not. */
export function repetitionValidity({
  code,
  analysis,
  failedBefore,
  timedOut = false,
  timeoutMs = REPETITION_TIMEOUT_MS,
}) {
  const reasons = [];
  if (timedOut) {
    reasons.push(
      `Vitest ran past ${Math.round(timeoutMs / 60_000)} minutes and was killed`,
    );
    return { verdict: "invalid", reasons };
  }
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
  timeoutMs = REPETITION_TIMEOUT_MS,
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
            timeoutMs,
          });
          const analysis = result.report
            ? analyzeVitestReport(result.report)
            : undefined;
          const key = `${config.id}|${target}`;
          const validity = repetitionValidity({
            code: result.code,
            analysis,
            failedBefore: firstFailed.get(key),
            timedOut: result.timedOut === true,
            timeoutMs,
          });
          if (analysis && !firstFailed.has(key)) {
            firstFailed.set(key, analysis.failed);
          }
          const ok = Boolean(analysis);
          // A repetition with a failed test, or an exit that says one
          // failed, is counted (`testsFailed`) but never timed: a suite
          // that stops early is faster than one that runs to its end, and
          // its wall time must not win a verdict.
          const timed = validity.verdict === "valid";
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
                    ...(timed ? { suiteMs: Math.round(result.wallMs) } : {}),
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
