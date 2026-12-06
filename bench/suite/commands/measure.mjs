// Measurements a program starts and watches (CS-721): `dyno measure start`
// returns a handle at once; `measure status <handle>` and `measure cancel
// <handle>` follow it. A caller polls `measure status`, reads the completion
// record, or sets a completion command in the store's hooks.json (hooks.mjs,
// CS-1747), which Dyno runs once when a measurement ends. The same file can
// name a reservation command to run before a local measurement starts and
// another after it ends.
//
// The store (DYNO_STATE, by default ~/.cesium-bench/dyno; the fake target's
// under fake/ in it):
//   measurements/<handle>.json   the measurement: what, who asked, its state
//                                and, once it ends, its completion record
//   measurements/<handle>.log    what the measurement printed (local only)
//   events.jsonl                 one completion record per line, appended
//                                when a measurement ends
//
// A measurement's states: waiting-for-quiet (other work keeps the machine
// busy), queued (behind another of dyno's measurements), waiting-for-lock
// (it left the quiet wait and its command is starting, but it doesn't hold
// the benchmark run lock yet: another run may), running (it holds the lock
// and measures; `started` is set then), and the ends: done, failed,
// canceled. Anything keyed to a measurement's state, such as a load
// generator, waits for running (CS-1732).
//
// The local target runs each measurement in a detached worker (`measure
// _work`, below) that waits until the machine is quiet (status.mjs), then
// runs the dyno command (`suite run`, `suite images`, `suite coldstart`,
// `suite tests`, `suite workapi` or `lab`) under the run lock. The fake target simulates one: nothing runs,
// and each `measure start`, `status` or `cancel` moves a simulated clock
// one minute and every fake measurement one step, so a sequence of calls
// always gives the same answers.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { busyMachineText, quietBarRecord } from "../busyMachine.mjs";
import { logTo, refusalOf, runHook } from "../hooks.mjs";
import { API_VERSION, DynoError } from "./dispatch.mjs";
import {
  dataRefusals,
  dataStatus,
  fakeMachineConditions,
  lockHolder,
  machineConditions,
  machineState,
} from "./status.mjs";

/** bench/dyno.mjs. */
const DYNO = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "dyno.mjs",
);

/** What a measurement can be, and the dyno command that does it. */
export const KINDS = {
  suite: ["suite", "run"],
  images: ["suite", "images"],
  coldstart: ["suite", "coldstart"],
  tests: ["suite", "tests"],
  workapi: ["suite", "workapi"],
  lab: ["lab"],
};

export const TERMINAL = new Set(["done", "failed", "canceled"]);

/**
 * The kinds whose command takes the benchmark run lock (suite.mjs's
 * takeLock). `lab` doesn't, so it reads running as it starts.
 */
export const TAKES_RUN_LOCK = new Set([
  "suite",
  "images",
  "coldstart",
  "tests",
  "workapi",
]);

/** The store's folder for a target. */
export function storeDirectory({ env = process.env, fake = false } = {}) {
  const base = env.DYNO_STATE ?? join(homedir(), ".cesium-bench", "dyno");
  return fake ? join(base, "fake") : base;
}

/**
 * The env variable that carries the measurement store's folder from the
 * worker to its command (CS-1757). A run isolates its own `DYNO_STATE`
 * (headlessToken.mjs's isolateTokenStore) before it takes the run lock, so
 * the command can't find its record by `DYNO_STATE`: this names the store
 * the worker wrote it in, whatever the command's own `DYNO_STATE` or
 * working tree (a worktree's) is.
 */
export const MEASUREMENT_STORE_ENV = "DYNO_MEASUREMENT_STORE";

/** The env variable that names the measurement a command belongs to. */
const MEASUREMENT_ENV = "DYNO_MEASUREMENT";

/** The store a measurement's command reads its record from. */
export function measurementStore({ env = process.env } = {}) {
  return env[MEASUREMENT_STORE_ENV] || storeDirectory({ env });
}

const recordPath = (dir, handle) => join(dir, "measurements", `${handle}.json`);

/** One measurement's record, or a problem if there is none. */
export function readMeasurement(dir, handle) {
  if (!/^[\w.-]+$/.test(handle) || !existsSync(recordPath(dir, handle))) {
    throw new DynoError("problem", `no measurement ${handle}`);
  }
  return JSON.parse(readFileSync(recordPath(dir, handle), "utf8"));
}

/**
 * Writes a record whole: to a file of its own, then renamed over the old
 * one, so a reader in another process never sees half of it.
 */
function save(dir, record) {
  mkdirSync(join(dir, "measurements"), { recursive: true });
  const file = recordPath(dir, record.handle);
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(temporary, file);
}

/**
 * Claims the one release of a measurement's reservation: true for the one
 * process that creates `<handle>.released`, false for any other (a worker
 * and a cancel that end it together).
 */
function claimRelease(dir, handle) {
  try {
    writeFileSync(
      join(dir, "measurements", `${handle}.released`),
      String(process.pid),
      { flag: "wx" },
    );
    return true;
  } catch {
    return false;
  }
}

/** Every measurement on record, oldest first. */
export function listMeasurements(dir) {
  const folder = join(dir, "measurements");
  if (!existsSync(folder)) {
    return [];
  }
  return readdirSync(folder)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(folder, f), "utf8")))
    .sort(
      (a, b) =>
        a.requested.localeCompare(b.requested) ||
        a.handle.localeCompare(b.handle),
    );
}

// The fake target's clock: one minute per call, from a fixed start.
const FAKE_EPOCH = Date.parse("2026-01-01T00:00:00.000Z");

function fakeClock(dir, advance) {
  const file = join(dir, "clock.json");
  const tick = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8")).tick
    : 0;
  const next = tick + (advance ? 1 : 0);
  if (advance) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, `${JSON.stringify({ tick: next })}\n`);
  }
  return FAKE_EPOCH + next * 60000;
}

/** Whole seconds from one ISO time to another (0 when either is missing). */
function secondsBetween(from, to) {
  if (!from || !to) {
    return 0;
  }
  return Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
}

/** The completion record: what a caller reads when a measurement ends. */
export function completion(record) {
  const duration =
    record.started && record.finished
      ? Math.round(
          (Date.parse(record.finished) - Date.parse(record.started)) / 1000,
        )
      : 0;
  return {
    api_version: API_VERSION,
    event: "measurement-finished",
    handle: record.handle,
    state: record.state,
    kind: record.kind,
    target: record.target,
    requested_by: record.requested_by,
    requested: record.requested,
    ...(record.waiting_for_lock_since
      ? { waiting_for_lock_since: record.waiting_for_lock_since }
      : {}),
    ...(record.lock_wait_s !== undefined
      ? { lock_wait_s: record.lock_wait_s }
      : {}),
    ...(record.started ? { started: record.started } : {}),
    finished: record.finished,
    duration_s: duration,
    run_id: record.result?.run_id ?? null,
    // The same ID under the command line's word (CS-1748).
    result_id: record.result?.run_id ?? null,
    verdict: record.result?.verdict ?? null,
    exit_code: record.exit_code ?? null,
    // Why a failed reservation command stopped it (hooks.mjs, CS-1747).
    ...(record.refused ? { refused: record.refused } : {}),
    // The quiet bars it waited for, and the verdict's words when any was
    // loosened (CS-1410).
    ...(record.quiet_bars ? { quiet_bars: record.quiet_bars } : {}),
    busy_machine: record.busy_machine ?? null,
    ...(record.result?.run_id
      ? {
          result_command: `dyno result show ${record.result.run_id}${record.target === "fake" ? " --fake" : ""} --json`,
        }
      : {}),
  };
}

/** The measurement's local log, where its hooks' output goes. */
const logOf = (dir, record) =>
  logTo(join(dir, "measurements", `${record.handle}.log`));

/**
 * Takes the reservation before a measurement starts: runs the configured
 * before-command. True when there is none or it succeeded. When it fails
 * (or has no usable config) the record is set up for `refuse`. Marked
 * before it runs, so whoever ends the measurement releases what it may
 * have taken, even partly.
 */
function reserve(dir, record, env) {
  const log = logOf(dir, record);
  record.reservation = "attempted";
  save(dir, record);
  const outcome = runHook(dir, "before", record.handle, { env, log });
  if (!outcome.ran) {
    // Nothing configured: nothing to release.
    delete record.reservation;
    return true;
  }
  record.hooks = { ...record.hooks, before: outcome };
  return outcome.ok;
}

/** Ends a measurement whose before-command failed: it never started. */
function refuse(dir, record, nowIso, env) {
  const refused = refusalOf(record.hooks.before);
  return finish(
    dir,
    record,
    "failed",
    nowIso,
    {
      refused,
      error: refused.message,
      exit_code: null,
      result: { run_id: null, verdict: null },
    },
    env,
  );
}

/**
 * Ends a measurement: its state, the after-command, its completion record
 * and the event line, then the completion command (CS-1747). A hook's own
 * failure is recorded in `record.hooks` and changes nothing else. The
 * after-command runs on every end once the before-command was tried, a
 * failed or canceled one too, and once: only the process that creates the
 * release file runs it, so a worker and a cancel that end the measurement
 * together don't both.
 */
function finish(dir, record, state, nowIso, extra = {}, env = process.env) {
  Object.assign(record, extra, { state, finished: nowIso });
  const log = logOf(dir, record);
  if (record.reservation === "attempted") {
    record.reservation = "released";
    save(dir, record);
    if (claimRelease(dir, record.handle)) {
      record.hooks = {
        ...record.hooks,
        after: runHook(dir, "after", record.handle, { env, log }),
      };
    }
  }
  record.completion = completion(record);
  save(dir, record);
  appendFileSync(
    join(dir, "events.jsonl"),
    `${JSON.stringify(record.completion)}\n`,
  );
  const notice = runHook(dir, "completion", record.handle, { env, log });
  if (notice.ran || notice.problem) {
    record.hooks = { ...record.hooks, completion: notice };
    save(dir, record);
  }
  return record;
}

/** A deterministic number in [0, 1) from text. */
const unit = (text, salt) =>
  parseInt(
    createHash("sha256").update(`${salt}\0${text}`).digest("hex").slice(0, 8),
    16,
  ) /
  2 ** 32;

/** The fake target's result for a measurement: the same request, the same result. */
export function fakeResult(record) {
  const key = `${record.kind} ${record.args.join(" ")}`;
  const change = 0.9 + unit(key, "change") * 0.2;
  const noise = 0.01 + unit(key, "noise") * 0.03;
  const verdict =
    change - 1 > noise ? "slower" : 1 - change > noise ? "faster" : "no change";
  const baseline = Math.round((8 + unit(key, "base") * 8) * 100) / 100;
  return {
    run_id: `fake-run-${record.handle.replace(/^fake-/, "")}`,
    verdict,
    metrics: {
      cpuP50: {
        ratio: Math.round(change * 1000) / 1000,
        noise: Math.round(noise * 1000) / 1000,
        values: {
          baseline_ms: baseline,
          candidate_ms: Math.round(baseline * change * 100) / 100,
        },
      },
    },
  };
}

/** One step of the fake target's simulation, for every live fake measurement. */
function advanceFake(dir, nowIso, env = process.env) {
  const live = listMeasurements(dir).filter((m) => !TERMINAL.has(m.state));
  for (const m of live) {
    if (m.state === "waiting-for-quiet") {
      m.fake.wait -= 1;
      if (m.fake.wait <= 0) {
        m.state = "queued";
      }
      save(dir, m);
    }
  }
  const locking = live.find((m) => m.state === "waiting-for-lock");
  if (locking) {
    // The simulated run lock's other holder lets go one step at a time.
    locking.fake.lock -= 1;
    if (locking.fake.lock <= 0) {
      locking.state = "running";
      locking.started = nowIso;
      locking.lock_wait_s = secondsBetween(
        locking.waiting_for_lock_since,
        nowIso,
      );
    }
    save(dir, locking);
  }
  const running = live.find(
    (m) => m.state === "running" && m.handle !== locking?.handle,
  );
  if (running) {
    running.fake.steps -= 1;
    if (running.fake.steps <= 0) {
      const outcome = running.fake.outcome;
      finish(
        dir,
        running,
        outcome,
        nowIso,
        {
          exit_code: outcome === "done" ? 0 : 1,
          result: outcome === "done" ? fakeResult(running) : undefined,
        },
        env,
      );
    } else {
      save(dir, running);
    }
  }
  promoteFake(dir, nowIso, env);
}

/**
 * Starts the first queued fake measurement when none runs or waits for the
 * lock: it reads waiting-for-lock for its `fake.lock` steps (another run
 * holds the lock), then running.
 */
function promoteFake(dir, nowIso, env = process.env) {
  const live = listMeasurements(dir).filter((m) => !TERMINAL.has(m.state));
  if (
    live.some((m) => m.state === "running" || m.state === "waiting-for-lock")
  ) {
    return;
  }
  const next = live.find((m) => m.state === "queued");
  if (next) {
    // Its reservation first; a before-command that fails refuses it, and
    // the next queued one gets its turn.
    if (!reserve(dir, next, env)) {
      refuse(dir, next, nowIso, env);
      promoteFake(dir, nowIso, env);
      return;
    }
    if (next.fake?.lock > 0) {
      next.state = "waiting-for-lock";
      next.waiting_for_lock_since = nowIso;
    } else {
      next.state = "running";
      next.started = nowIso;
    }
    save(dir, next);
  }
}

/** The handle a new measurement gets. */
function newHandle(dir, fake, now) {
  if (fake) {
    const n = listMeasurements(dir).length + 1;
    return `fake-${String(n).padStart(4, "0")}`;
  }
  const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
  return `m-${stamp}-${randomBytes(2).toString("hex")}`;
}

/** Who asked: the command line, unless --caller names a program. */
const requestedBy = (opts, env) =>
  opts.caller
    ? { via: "caller", caller: String(opts.caller) }
    : { via: env.DYNO_VIA ?? "cli" };

/**
 * Starts a measurement. `kind` is a key of KINDS, `args` its command's
 * arguments (checked by the caller). Refuses on out-of-date data and, with
 * `noQueue`, on a machine that isn't quiet.
 */
export async function startMeasurement({
  kind,
  args,
  opts = {},
  env = process.env,
  fake = false,
  spawnWorker = spawnLocalWorker,
}) {
  const dir = storeDirectory({ env, fake });
  const data = await dataStatus({ fake, env });
  const refusals = dataRefusals(data);
  if (refusals.length) {
    throw new DynoError("refused", `out-of-date data: ${refusals.join(" ")}`, {
      out_of_date: data.out_of_date,
    });
  }
  const now = fake ? fakeClock(dir, true) : Date.now();
  const nowIso = new Date(now).toISOString();
  if (opts["no-queue"]) {
    const state = measureStatus({ env, fake, advance: false });
    if (state.state !== "quiet" || !state.machine.quiet_enough) {
      throw new DynoError(
        "refused",
        `the machine isn't quiet (${state.state}${state.machine.reasons.length ? `; ${state.machine.reasons.join("; ")}` : ""}); --no-queue: not queuing`,
        { state: state.state },
      );
    }
  }
  const record = {
    api_version: API_VERSION,
    handle: newHandle(dir, fake, now),
    kind,
    args,
    target: fake ? "fake" : "local",
    requested_by: requestedBy(opts, env),
    requested: nowIso,
    state: "queued",
    // The bars it waits for, from the environment its worker inherits
    // (CS-1410): each with where it came from.
    quiet_bars: quietBarRecord(env),
  };
  const busy = busyMachineText(record.quiet_bars);
  record.busy_machine = busy ?? null;
  if (fake) {
    const wait = Number(opts["fake-wait"] ?? 0);
    const steps = Number(opts["fake-steps"] ?? 2);
    const lock = Number(opts["fake-lock-wait"] ?? 0);
    const outcome = String(opts["fake-outcome"] ?? "done");
    if (lock > 0 && !TAKES_RUN_LOCK.has(kind)) {
      throw new DynoError(
        "usage",
        `--fake-lock-wait: ${kind} takes no run lock, so it has no lock to wait for`,
      );
    }
    if (
      !Number.isInteger(wait) ||
      wait < 0 ||
      !Number.isInteger(lock) ||
      lock < 0 ||
      !Number.isInteger(steps) ||
      steps < 1
    ) {
      throw new DynoError(
        "usage",
        "--fake-wait and --fake-lock-wait are whole numbers ≥ 0, --fake-steps ≥ 1",
      );
    }
    if (!["done", "failed"].includes(outcome)) {
      throw new DynoError(
        "usage",
        `--fake-outcome: done or failed, not "${outcome}"`,
      );
    }
    record.fake = { wait, steps, lock, outcome };
    record.state = wait > 0 ? "waiting-for-quiet" : "queued";
    save(dir, record);
    promoteFake(dir, nowIso, env);
  } else {
    save(dir, record);
    record.worker_pid = spawnWorker(dir, record, env);
    save(dir, record);
  }
  return describeMeasurement(readMeasurement(dir, record.handle), now);
}

/** A measurement as `measure status` reports it (values only in `result show --values`). */
export function describeMeasurement(record, now) {
  const since = record.started ?? record.requested;
  return {
    handle: record.handle,
    kind: record.kind,
    args: record.args,
    target: record.target,
    state: record.state,
    requested_by: record.requested_by,
    requested: record.requested,
    ...(record.waiting_for_lock_since
      ? { waiting_for_lock_since: record.waiting_for_lock_since }
      : {}),
    ...(record.lock_wait_s !== undefined
      ? { lock_wait_s: record.lock_wait_s }
      : {}),
    ...(record.mark_running_error
      ? { mark_running_error: record.mark_running_error }
      : {}),
    ...(record.refused ? { refused: record.refused } : {}),
    // What each hook did (never the commands themselves).
    ...(record.hooks ? { hooks: record.hooks } : {}),
    ...(record.started ? { started: record.started } : {}),
    ...(record.finished ? { finished: record.finished } : {}),
    for_seconds: Math.max(
      0,
      Math.round(
        ((record.finished ? Date.parse(record.finished) : now) -
          Date.parse(since)) /
          1000,
      ),
    ),
    run_id: record.result?.run_id ?? null,
    result_id: record.result?.run_id ?? null,
    verdict: record.result?.verdict ?? null,
    ...(record.quiet_bars ? { quiet_bars: record.quiet_bars } : {}),
    busy_machine: record.busy_machine ?? null,
    completion: record.completion ?? null,
    status_command: `dyno measure status ${record.handle}${record.target === "fake" ? " --fake" : ""} --json`,
  };
}

/** One measurement's status; the fake target moves one step first. */
export function measurementStatus({ handle, env = process.env, fake = false }) {
  const dir = storeDirectory({ env, fake });
  readMeasurement(dir, handle);
  let now = Date.now();
  if (fake) {
    now = fakeClock(dir, true);
    advanceFake(dir, new Date(now).toISOString(), env);
  } else {
    reapLocal(dir, handle, now, env);
  }
  return describeMeasurement(readMeasurement(dir, handle), now);
}

/** Cancels a measurement that hasn't ended. */
export function cancelMeasurement({ handle, env = process.env, fake = false }) {
  const dir = storeDirectory({ env, fake });
  const record = readMeasurement(dir, handle);
  const now = fake ? fakeClock(dir, true) : Date.now();
  const nowIso = new Date(now).toISOString();
  if (TERMINAL.has(record.state)) {
    return { canceled: false, ...describeMeasurement(record, now) };
  }
  if (!fake && record.worker_pid && alive(record.worker_pid)) {
    // The worker leads its own process group, with the run under it.
    try {
      process.kill(-record.worker_pid, "SIGTERM");
    } catch {
      // Already gone.
    }
  }
  finish(dir, record, "canceled", nowIso, {}, env);
  if (fake) {
    promoteFake(dir, nowIso, env);
  }
  return {
    canceled: true,
    ...describeMeasurement(readMeasurement(dir, handle), now),
  };
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/** A local measurement whose worker died without ending it: failed. */
function reapLocal(dir, handle, now, env = process.env) {
  const record = readMeasurement(dir, handle);
  if (
    !TERMINAL.has(record.state) &&
    record.worker_pid &&
    !alive(record.worker_pid)
  ) {
    finish(
      dir,
      record,
      "failed",
      new Date(now).toISOString(),
      { error: "its worker ended without finishing it" },
      env,
    );
  }
}

/**
 * The machine's state (status.mjs) with the target's live measurements:
 * `dyno status`. `advance: false` reads the fake target without moving it.
 */
export function measureStatus({
  env = process.env,
  fake = false,
  advance = false,
} = {}) {
  const dir = storeDirectory({ env, fake });
  let now = Date.now();
  if (fake) {
    now = fakeClock(dir, advance);
    if (advance) {
      advanceFake(dir, new Date(now).toISOString(), env);
    }
  } else {
    for (const m of listMeasurements(dir).filter(
      (r) => !TERMINAL.has(r.state),
    )) {
      reapLocal(dir, m.handle, now, env);
    }
  }
  const live = listMeasurements(dir).filter((m) => !TERMINAL.has(m.state));
  const holder = fake ? undefined : lockHolder({ env });
  // While a measurement runs, one reading, so status calls don't add
  // bursts of ps and ioreg inside it.
  const measuring =
    Boolean(holder) || live.some((m) => m.state === "running");
  const conditions = fake
    ? fakeMachineConditions({ env, measuring })
    : machineConditions({ env, measuring });
  const state = machineState({
    holder,
    measurements: live,
    now,
    conditions,
  });
  return {
    target: fake ? "fake" : "local",
    state: state.state,
    current: state.current,
    waiting: state.waiting,
    machine: conditions,
    now: new Date(now).toISOString(),
    events: join(dir, "events.jsonl"),
  };
}

/**
 * The `dyno suite` commands that measure, the kinds of `measure start`
 * (`lab` is the other): typed directly, they run inside the reservation.
 */
export const MEASURING_SUITE_COMMANDS = new Set([
  "run",
  "images",
  "coldstart",
  "tests",
]);

/**
 * Whether a command runs as a measurement's own command, inside the
 * reservation its worker holds: DYNO_MEASUREMENT names a record that is
 * waiting for the run lock or running. A name alone isn't enough, since
 * anything can set the variable.
 */
function insideMeasurement(env) {
  const handle = env[MEASUREMENT_ENV];
  if (!handle) {
    return false;
  }
  try {
    const record = readMeasurement(measurementStore({ env }), handle);
    return record.state === "waiting-for-lock" || record.state === "running";
  } catch {
    return false;
  }
}

/** The exit codes a signal leaves, as a shell reports them. */
const SIGNAL_EXIT = { SIGINT: 130, SIGTERM: 143 };

/**
 * Runs a measuring command that isn't a `measure start` (`dyno suite run`,
 * `lab`, `node bench/run.mjs`, … from the command line) inside the
 * reservation commands (CS-1747): the before-command first, refusing with
 * exit 4 and its reason when it fails, and the after-command whatever the
 * command's end. These runs have no measurement record, so the hooks get a
 * handle made for the run (`run-<time>-<hex>`), and no completion command
 * runs.
 *
 * The after-command runs exactly once, once the before-command was tried:
 * when the run ends or throws, and also when the process exits early
 * (`process.exit`) or takes SIGINT or SIGTERM, which skip `finally`. On a
 * signal it then exits 130 or 143, unless another listener (the run lock's,
 * Playwright's) is left to end the process itself. A signal that comes
 * while the before-command runs is handled once it returns.
 *
 * A measurement's own command (DYNO_MEASUREMENT names a live record: see
 * insideMeasurement) is already inside its worker's reservation, so it runs
 * as it is. `log` and `signals` (the process, for its listeners and exit)
 * are for tests.
 */
export async function withReservation({
  env = process.env,
  run,
  log = (text) => process.stderr.write(text),
  signals = process,
}) {
  if (insideMeasurement(env)) {
    return run();
  }
  const dir = storeDirectory({ env });
  const handle = `run-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(2).toString("hex")}`;
  let before;
  let released = false;
  const listeners = [];
  const release = () => {
    if (released) {
      return;
    }
    released = true;
    for (const [event, listener] of listeners) {
      signals.off(event, listener);
    }
    if (before?.ran) {
      runHook(dir, "after", handle, { env, log });
    }
  };
  const onSignal = (signal) => {
    release();
    if (signals.listenerCount(signal) === 0) {
      signals.exit(SIGNAL_EXIT[signal]);
    }
  };
  // Listening from before the before-command, so a lock it takes while a
  // signal waits is still released.
  listeners.push(["exit", release], ["SIGINT", onSignal], ["SIGTERM", onSignal]);
  for (const [event, listener] of listeners) {
    signals.on(event, listener);
  }
  try {
    before = runHook(dir, "before", handle, { env, log });
    if (before.ran && !before.ok) {
      const refused = refusalOf(before);
      throw new DynoError("refused", refused.message, { refused });
    }
    return await run();
  } finally {
    release();
  }
}

/** Starts the detached worker for a local measurement; returns its pid. */
function spawnLocalWorker(dir, record, env) {
  const log = join(dir, "measurements", `${record.handle}.log`);
  const fd = openSync(log, "a");
  try {
    const child = spawn(
      process.execPath,
      [DYNO, "measure", "_work", record.handle],
      {
        detached: true,
        stdio: ["ignore", fd, fd],
        env: { ...env, DYNO_STATE: env.DYNO_STATE ?? join(dir) },
      },
    );
    child.unref();
    return child.pid;
  } finally {
    closeSync(fd);
  }
}

/**
 * A dyno command's JSON answer from what it printed. A command that
 * installs or checks out something first (`suite tests --commits`: pnpm's
 * progress) prints that ahead of the answer, which is the object that
 * starts at the last line holding only "{". Undefined when there is none.
 */
export function parseAnswer(text) {
  try {
    return JSON.parse(text);
  } catch {
    const at = text.lastIndexOf("\n{\n");
    if (at < 0) {
      return undefined;
    }
    try {
      return JSON.parse(text.slice(at + 1));
    } catch {
      return undefined;
    }
  }
}

/**
 * How long a measurement's command may print nothing before the worker
 * calls it stalled (CS-1757): 2 hours (7200 s). It has to outlast the
 * longest silent phase any kind allows. That is `suite tests`: a snapshot
 * build (BUILD_TIMEOUT_MS, 30 minutes, its output piped to the suite, not
 * through) and then one Vitest repetition (REPETITION_TIMEOUT_MS, 60
 * minutes, `stdio: ignore`) can follow each other with nothing printed in
 * between, 90 minutes in all; the 30 minutes on top are margin. The other
 * kinds print more often: `coldstart` waits 45 s per page by default and
 * prints per repetition, `images` and `lab` print per case, and `suite`'s
 * other steps are bounded by 60 s or less. `DYNO_MEASURE_STALL_S` sets it
 * in seconds; 0 turns it off.
 */
export const DEFAULT_STALL_S = 7200;

/** How long a stalled command has to end after SIGTERM before SIGKILL. */
const KILL_GRACE_MS = 10000;

/**
 * Sends `signal` to the command's whole process group, so a browser, a dev
 * server or Vitest's workers it started don't outlive it holding the GPU
 * or a port. The command leads its own group (`runDynoCommand` spawns it
 * `detached`). A child with no group of its own (a fake) gets it alone.
 */
function signalGroup(child, signal) {
  if (child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // No such group: fall through to the process itself.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Already gone.
  }
}

/** The stall bound in milliseconds from `env`, or 0 for none. */
export function stallBoundMs(env = process.env) {
  const raw = env.DYNO_MEASURE_STALL_S;
  const seconds = raw === undefined || raw === "" ? DEFAULT_STALL_S : Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

/**
 * Watches a measurement's command: collects what it prints to stdout and
 * passes stderr to `log`. A command that prints nothing for `stallMs` is
 * stalled: it is sent SIGTERM (which releases the benchmark run lock, as
 * a process's exit does, runLock.mjs) and SIGKILL after `graceMs`, each to
 * the command's whole process group (`signalGroup`), and
 * the result says why. Resolves when the command has ended.
 */
export function superviseCommand(
  child,
  { log, stallMs = 0, graceMs = KILL_GRACE_MS },
) {
  return new Promise((resolve) => {
    let out = "";
    let stalled;
    let quiet;
    let hardKill;
    const watch = () => {
      clearTimeout(quiet);
      if (stallMs > 0 && stalled === undefined) {
        quiet = setTimeout(() => {
          stalled = `its command printed nothing for ${Math.round(stallMs / 1000)} s and is stalled; it was stopped and the benchmark run lock released`;
          log(`failed: ${stalled}\n`);
          signalGroup(child, "SIGTERM");
          hardKill = setTimeout(() => signalGroup(child, "SIGKILL"), graceMs);
        }, stallMs);
      }
    };
    watch();
    child.stdout.on("data", (chunk) => {
      out += chunk;
      watch();
    });
    child.stderr.on("data", (chunk) => {
      log(String(chunk));
      watch();
    });
    child.on("exit", (code) => {
      clearTimeout(quiet);
      clearTimeout(hardKill);
      if (stalled !== undefined) {
        // The leader is gone; whatever of its group ignored SIGTERM goes too.
        signalGroup(child, "SIGKILL");
      }
      resolve({ code: code ?? 1, out, stalled });
    });
  });
}

/**
 * The environment a measurement's command runs in: the worker's, naming the
 * measurement and the store its record is in.
 */
export function commandEnv(record, env) {
  return {
    ...env,
    DYNO_VIA: record.requested_by.via,
    ...(record.requested_by.caller
      ? { DYNO_CALLER: record.requested_by.caller }
      : {}),
    DYNO_MEASUREMENT: record.handle,
    [MEASUREMENT_STORE_ENV]: storeDirectory({ env }),
  };
}

/** Runs the measurement's dyno command, reading its JSON answer. */
async function runDynoCommand(record, env, log) {
  const child = spawn(
    process.execPath,
    [DYNO, ...KINDS[record.kind], ...record.args, "--json"],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: commandEnv(record, env),
      // Its own process group, so a stall stops all of it (superviseCommand).
      detached: true,
    },
  );
  // A cancel signals the worker's group, which no longer holds the command:
  // pass it on to the command's group, then end as the signal would.
  const onTerm = () => {
    signalGroup(child, "SIGTERM");
    process.exit(143);
  };
  process.once("SIGTERM", onTerm);
  let supervised;
  try {
    supervised = await superviseCommand(child, {
      log,
      stallMs: stallBoundMs(env),
    });
  } finally {
    process.off("SIGTERM", onTerm);
  }
  const { code, out, stalled } = supervised;
  const answer = parseAnswer(out);
  if (answer === undefined) {
    log(out);
  } else if (code !== 0 && typeof answer.message === "string") {
    // The command's own reason, in the log. It printed this as JSON on
    // stdout, which is read only once it ends (CS-1757).
    log(`failed: ${answer.message}\n`);
  }
  return { code, answer: answer ?? {}, ...(stalled ? { stalled } : {}) };
}

/**
 * The waiter's gate: whether measurement `handle` may start, from `dyno
 * status`'s answer. It may when no other measurement runs and the machine
 * is quiet enough by the quiet rule (status.mjs). `machine` is kept for
 * the record's `machine_at_start`.
 */
export function quietGate(status, handle) {
  // Another measurement past the gate but not holding the lock yet counts
  // too, so only one measurement at a time is on its way to the lock.
  const others = Boolean(
    (status.current && status.current.handle !== handle) ||
      status.waiting?.some(
        (w) => w.handle !== handle && w.state === "waiting-for-lock",
      ),
  );
  return {
    quiet: !others && status.machine.quiet_enough,
    others,
    reasons: status.machine.reasons,
    machine: status.machine,
  };
}

/**
 * Called by a measurement's command once it holds the benchmark run lock
 * (`DYNO_MEASUREMENT` names the handle): waiting-for-lock becomes running,
 * and `started` is when it began to measure. It waits (up to `waitMs`) while
 * another record still reads running, which is the lock's previous holder
 * whose worker hasn't written its end yet, so two never read running at once.
 * A measurement that was canceled meanwhile stays canceled.
 */
export async function markMeasurementRunning({
  handle,
  env = process.env,
  waitMs = 10000,
  pollMs = 100,
  now = () => new Date().toISOString(),
}) {
  const dir = measurementStore({ env });
  const deadline = Date.now() + waitMs;
  const another = () =>
    listMeasurements(dir).some(
      (m) => m.handle !== handle && m.state === "running",
    );
  while (another() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
  }
  const record = readMeasurement(dir, handle);
  if (record.state !== "waiting-for-lock") {
    return record;
  }
  record.state = "running";
  record.started = now();
  record.lock_wait_s = secondsBetween(
    record.waiting_for_lock_since,
    record.started,
  );
  save(dir, record);
  return record;
}

/** Notes on a record that marking it running failed (CS-1732). */
export function recordMarkRunningError({
  handle,
  message,
  env = process.env,
}) {
  const dir = measurementStore({ env });
  const record = readMeasurement(dir, handle);
  record.mark_running_error = String(message);
  save(dir, record);
}

/**
 * The local worker: waits for a quiet machine, runs the measurement, ends
 * it, keeping the machine's figures at its start in `machine_at_start`.
 * `runCommand`, `status`, `quiet` and `pollMs` are for tests.
 */
export async function work({
  handle,
  env = process.env,
  runCommand = runDynoCommand,
  status = () => measureStatus({ env }),
  quiet = () => quietGate(status(), handle),
  pollMs = 15000,
  log = (text) => process.stdout.write(text),
}) {
  const dir = storeDirectory({ env });
  let gate;
  for (;;) {
    if (TERMINAL.has(readMeasurement(dir, handle).state)) {
      return readMeasurement(dir, handle);
    }
    gate = quiet();
    // Read again: a cancel may have come while the machine was checked.
    const record = readMeasurement(dir, handle);
    if (TERMINAL.has(record.state)) {
      return record;
    }
    if (gate.quiet) {
      break;
    }
    const state = gate.others ? "queued" : "waiting-for-quiet";
    if (record.state !== state) {
      record.state = state;
      save(dir, record);
      log(
        `${state}: ${gate.others ? "another measurement runs" : gate.reasons.join("; ")}\n`,
      );
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  const record = readMeasurement(dir, handle);
  // It has left the quiet wait: the reservation next (hooks.mjs). A failed
  // before-command ends it here, refused, with the after-command still run.
  if (!reserve(dir, record, env)) {
    return refuse(dir, record, new Date().toISOString(), env);
  }
  // Its command takes the run lock before it
  // measures (takeLock in suite.mjs, which then calls markMeasurementRunning),
  // and another run may hold it: until then the state is waiting-for-lock,
  // not running (CS-1732). `lab` takes no run lock, so it runs at once.
  if (TAKES_RUN_LOCK.has(record.kind)) {
    record.state = "waiting-for-lock";
    record.waiting_for_lock_since = new Date().toISOString();
    log("waiting-for-lock: its command is taking the benchmark run lock\n");
  } else {
    record.state = "running";
    record.started = new Date().toISOString();
  }
  // What ran beside it: the foreground, background and GPU figures the
  // quiet rule read when it let the measurement start (CS-1179).
  if (gate.machine) {
    record.machine_at_start = gate.machine;
  }
  save(dir, record);
  const { code, answer, stalled } = await runCommand(record, env, log);
  const latest = readMeasurement(dir, handle);
  if (TERMINAL.has(latest.state)) {
    // Canceled while it ran.
    return latest;
  }
  return finish(
    dir,
    latest,
    code === 0 && !stalled ? "done" : "failed",
    new Date().toISOString(),
    {
      exit_code: code,
      ...(stalled ? { error: stalled } : {}),
      result: {
        run_id: answer.run_id ?? null,
        verdict: answer.ok === undefined ? null : answer.ok ? "ran" : "failed",
        ...(answer.results ? { results: answer.results } : {}),
        ...(answer.file ? { file: answer.file } : {}),
      },
    },
    env,
  );
}
