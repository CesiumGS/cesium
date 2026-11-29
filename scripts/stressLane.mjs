#!/usr/bin/env node
// The nightly stress lane (CS-1478): the whole suite, the quarantine with
// it, in a shuffled order, while a CPU load generator keeps every core
// busy. A test that passes here doesn't depend on its order or on the
// machine's load. Each run's record goes to the results store outside the
// repository (~/.cesium-bench/stress, or --out), since it carries the
// machine's load.
//
//   node scripts/stressLane.mjs [--seed <n>] [--load <threads>] [--out <dir>] [-- <vitest args>]
//
// It is a heavy step: run it under the cpu-heavy lock (AGENTS.md, "Testing
// cadence"). It waits first while `dyno status` says a measurement runs or
// waits. It exits 1 when a file outside the quarantine fails: file an
// item for it and add it to the quarantine (test/quarantine.ts and
// AGENTS.md). A quarantined file that passes is listed as a candidate to
// leave the quarantine.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, loadavg, tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { QUARANTINED_FILES } from "../test/quarantine.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The record's format; a change that drops or renames a field moves it. */
export const STRESS_SCHEMA = 1;
/** The longest a load thread spins, so none outlives a lane that hangs. */
const LOAD_MAX_MS = 4 * 60 * 60 * 1000;

const USAGE =
  "usage: node scripts/stressLane.mjs [--seed <n>] [--load <threads>] [--out <dir>] [-- <vitest args>]";

/**
 * The lane's options from its arguments: a seed (a random one when none is
 * given, recorded so the order can be run again), the load threads (one per
 * core by default), the results folder, and arguments for Vitest after `--`
 * (files, to run a part of the suite).
 */
export function parseArgs(argv, { cores = availableParallelism(), random = Math.random } = {}) {
  const options = {
    seed: Math.floor(random() * 2 ** 31),
    load: cores,
    out: join(homedir(), ".cesium-bench", "stress"),
    vitest: [],
  };
  const whole = (flag, value) => {
    if (!/^\d+$/.test(value ?? "")) {
      throw new Error(`${flag} takes a whole number, not "${value ?? ""}"; ${USAGE}`);
    }
    return Number(value);
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      options.vitest = argv.slice(i + 1);
      break;
    } else if (arg === "--seed") {
      options.seed = whole(arg, argv[++i]);
    } else if (arg === "--load") {
      options.load = whole(arg, argv[++i]);
    } else if (arg === "--out") {
      const out = argv[++i];
      if (!out) {
        throw new Error(`--out takes a folder; ${USAGE}`);
      }
      options.out = out;
    } else {
      throw new Error(`unknown argument "${arg}"; ${USAGE}`);
    }
  }
  return options;
}

/** A path from the repository root, with forward slashes. */
const fromRoot = (root, file) => relative(root, file).split(sep).join("/");

/**
 * The run's record from Vitest's JSON report: each failed file with its
 * failed tests and the first line of each message, the failures outside the
 * quarantine (new: each wants an item and a place in the quarantine), and
 * the quarantined files that passed.
 */
export function recordOf(report, { root, quarantined, ...run }) {
  const files = (report.testResults ?? []).map((f) => ({
    file: fromRoot(root, f.name),
    status: f.status,
    failed: (f.assertionResults ?? [])
      .filter((t) => t.status === "failed")
      .map((t) => ({
        test: t.fullName ?? t.title,
        message: String(t.failureMessages?.[0] ?? f.message ?? "").split("\n")[0],
      })),
    // A file that fails to load has no failed test, only its message.
    message: f.status === "failed" && f.message ? String(f.message).split("\n")[0] : undefined,
  }));
  const failed = files.filter((f) => f.status === "failed");
  const inQuarantine = new Set(quarantined);
  return {
    schema: STRESS_SCHEMA,
    ...run,
    files: files.length,
    tests: report.numTotalTests ?? 0,
    failed_tests: report.numFailedTests ?? 0,
    failed,
    new_failures: failed.filter((f) => !inQuarantine.has(f.file)).map((f) => f.file),
    quarantine_passed: files
      .filter((f) => inQuarantine.has(f.file) && f.status === "passed")
      .map((f) => f.file),
    quarantine_failed: failed.filter((f) => inQuarantine.has(f.file)).map((f) => f.file),
  };
}

/**
 * The lane's exit code: 1 for a failure outside the quarantine, an
 * unhandled error, a run that didn't finish, or a non-zero Vitest exit
 * that the quarantine's own failures don't account for; 0 otherwise.
 */
export function exitOf(record, vitestExit) {
  if (record.new_failures.length > 0) {
    return 1;
  }
  const run = record.run;
  if (!run || run.unhandled.length > 0 || !["passed", "failed"].includes(run.reason)) {
    return 1;
  }
  if (vitestExit === 0) {
    return 0;
  }
  // Only quarantined files failed: that, and nothing else, is the exit.
  return record.quarantine_failed.length > 0 && run.reason === "failed" ? 0 : 1;
}

/** How often, and how many times, the lane asks Dyno whether a measurement runs. */
const DYNO_POLL_MS = 30_000;
const DYNO_POLLS = 240;

/**
 * Whether Dyno lets heavy work start: `dyno status --json`'s state is
 * neither `busy` (a measurement runs) nor `waiting-for-quiet` (one waits).
 * An answer that can't be read holds the lane, as a busy one does.
 */
export function dynoLets(answer) {
  return answer?.ok === true && answer.state === "quiet";
}

/** Waits until Dyno lets heavy work start (AGENTS.md, "Testing cadence"). */
async function waitForDyno() {
  for (let i = 0; i < DYNO_POLLS; i++) {
    let answer;
    try {
      answer = JSON.parse(
        execFileSync(process.execPath, [join(ROOT, "bench", "dyno.mjs"), "status", "--json"], {
          cwd: ROOT,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    } catch {
      answer = undefined;
    }
    if (dynoLets(answer)) {
      return;
    }
    if (i === 0) {
      console.log(`stress lane: Dyno says ${answer?.state ?? "nothing readable"}; waiting for its measurement`);
    }
    await new Promise((resolve) => setTimeout(resolve, DYNO_POLL_MS));
  }
  throw new Error(`Dyno didn't let heavy work start in ${(DYNO_POLLS * DYNO_POLL_MS) / 60_000} minutes; no run`);
}

/** One spinning thread per `count`, each ended by `stop`. */
function startLoad(count) {
  const code = `
    const end = Date.now() + ${LOAD_MAX_MS};
    let x = 0;
    while (Date.now() < end) {
      for (let i = 0; i < 1e6; i++) x = (x * 1103515245 + 12345) | 0;
    }
  `;
  const threads = Array.from({ length: count }, () => new Worker(code, { eval: true }));
  return () => Promise.all(threads.map((t) => t.terminate()));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await waitForDyno();
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  const scratch = mkdtempSync(join(tmpdir(), "stress-lane-"));
  const reportFile = join(scratch, "report.json");
  const runFile = join(scratch, "run.json");
  const startedAt = new Date();
  const stopLoad = startLoad(options.load);
  console.log(
    `stress lane: ${commit.slice(0, 10)}, seed ${options.seed}, ${options.load} load threads; the whole suite with the quarantine, shuffled`,
  );
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          join(ROOT, "node_modules", "vitest", "vitest.mjs"),
          "run",
          "--sequence.shuffle",
          `--sequence.seed=${options.seed}`,
          "--reporter=default",
          "--reporter=json",
          `--reporter=${join(ROOT, "scripts", "stressLaneReporter.mjs")}`,
          `--outputFile.json=${reportFile}`,
          ...options.vitest,
        ],
        {
          cwd: ROOT,
          stdio: "inherit",
          env: { ...process.env, TEST_QUARANTINE: "with", STRESS_LANE_RUN: runFile },
        },
      );
      child.on("error", reject);
      child.on("exit", (exitCode, signal) => resolve(exitCode ?? (signal ? 1 : 0)));
    });
  } finally {
    await stopLoad();
  }
  let report;
  let run;
  try {
    run = JSON.parse(readFileSync(runFile, "utf8"));
  } catch {
    run = undefined; // no reporter answer: exitOf fails the lane
  }
  try {
    report = JSON.parse(readFileSync(reportFile, "utf8"));
  } catch {
    rmSync(scratch, { recursive: true, force: true });
    console.error(`stress lane: Vitest wrote no report (exit ${code}); no record kept`);
    process.exit(1);
  }
  rmSync(scratch, { recursive: true, force: true });
  const endedAt = new Date();
  const record = recordOf(report, {
    root: ROOT,
    quarantined: QUARANTINED_FILES,
    commit,
    seed: options.seed,
    load_threads: options.load,
    vitest_args: options.vitest,
    started_at: startedAt.toISOString(),
    ended_at: endedAt.toISOString(),
    load_average_at_end: loadavg(),
    vitest_exit: code,
    run,
  });
  mkdirSync(options.out, { recursive: true });
  const name = `stress-${startedAt.toISOString().replace(/[:.]/g, "-")}-${commit.slice(0, 10)}.json`;
  const out = join(options.out, name);
  writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
  console.log(`stress lane: record ${out}`);
  for (const f of record.new_failures) {
    console.log(`stress lane: NEW FAILURE ${f}: file an item, and add the file to the quarantine (test/quarantine.ts, AGENTS.md)`);
  }
  for (const f of record.quarantine_failed) {
    console.log(`stress lane: still failing in quarantine: ${f}`);
  }
  for (const f of record.quarantine_passed) {
    console.log(`stress lane: passed, in quarantine: ${f} (a candidate to leave it, once fixed)`);
  }
  for (const e of run?.unhandled ?? []) {
    console.log(`stress lane: UNHANDLED ERROR ${e}`);
  }
  if (run && !["passed", "failed"].includes(run.reason)) {
    console.log(`stress lane: the run ended ${run.reason}`);
  }
  process.exit(exitOf(record, code));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`stress lane: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
