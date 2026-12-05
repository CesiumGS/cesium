// Commands the owner sets in Dyno's local configuration, run around a
// measurement (CS-1747). Three, all optional:
//
//   completion  run once when a measurement ends (done, failed or canceled),
//               with the measurement's handle as its last argument;
//   before      run before a local measurement starts, to reserve what it
//               needs (a machine-wide lock, say); a failure refuses the
//               measurement, with a structured reason;
//   after       run once the measurement has ended, to release it; it runs
//               on every end, a failed or canceled one too.
//
// They live in `hooks.json` in the target's store folder (DYNO_STATE, by
// default ~/.cesium-bench/dyno; the fake target's is under fake/ in it),
// outside the repository, and are values the owner writes there: nothing
// in a checked-in file names a command, and Dyno has no default (AGENTS.md
// rule 7). A command is an argument array, `["program", "arg", …]`, run
// directly with no shell, so nothing a measurement carries is interpolated
// into a command line. Since what the file holds runs as the owner, it is
// refused when it is a symbolic link, belongs to another user, or anyone but
// its owner can write it or its folder.
//
//   { "completion": ["notify", "--finished"],
//     "before": ["reserve", "--wait"],
//     "after": ["release"],
//     "timeout_s": 60 }
//
// (A shape only; the file is the owner's.) Each command's own failure is
// recorded in the measurement's record (`hooks`) and never changes how the
// measurement ended, except a failed `before`, which is the refusal.
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import process from "node:process";

/** The hooks, in the order a measurement meets them. */
export const HOOKS = ["before", "after", "completion"];

/** How long a command may run before it is stopped, in seconds. */
export const DEFAULT_TIMEOUT_S = 60;

/** The exit-code name a refused reservation carries in `--json`. */
export const REFUSED_CODE = "reservation-refused";

/** Where a store's hooks are. */
export const hooksFile = (dir) => join(dir, "hooks.json");

const KEYS = new Set([...HOOKS, "timeout_s"]);

/** Why a hooks.json can't be trusted, or undefined when it can. */
function untrusted(dir, file) {
  if (process.platform === "win32") {
    return undefined;
  }
  if (lstatSync(file).isSymbolicLink()) {
    return "hooks.json is a symbolic link; it was not read";
  }
  if ((statSync(dir).mode & 0o022) !== 0) {
    return "the folder hooks.json is in is writable by others; it was not read (chmod go-w it)";
  }
  return undefined;
}

/**
 * The hooks configured in a store: `{ commands, timeoutS }` with only the
 * ones that are set, or `{ problem }` when the file can't be trusted (it
 * isn't JSON, names something else, is a symbolic link, belongs to another
 * user, or others can write it or its folder). Never throws: a broken file
 * must not stop a measurement's own bookkeeping. The problem names the
 * file's trouble, never a command.
 *
 * `uid` is the user the file must belong to: this process's, by default
 * (tests pass another).
 */
export function readHooks(dir, { uid = process.getuid?.() } = {}) {
  const file = hooksFile(dir);
  const none = { commands: {}, timeoutS: DEFAULT_TIMEOUT_S };
  const setAside = (problem) => ({ ...none, problem });
  try {
    lstatSync(file);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return none;
    }
    return setAside("hooks.json can't be read");
  }
  let config;
  try {
    const problem = untrusted(dir, file);
    if (problem) {
      return setAside(problem);
    }
    // Opened once and checked by its descriptor, so the file read is the
    // file checked; O_NOFOLLOW refuses a link swapped in after the lstat.
    const fd = openSync(
      file,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    );
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) {
        return setAside("hooks.json is not a regular file; it was not read");
      }
      if (process.platform !== "win32") {
        if (uid !== undefined && st.uid !== uid) {
          return setAside(
            "hooks.json belongs to another user; it was not read",
          );
        }
        if ((st.mode & 0o022) !== 0) {
          return setAside(
            "hooks.json is writable by others; it was not read (chmod go-w it)",
          );
        }
      }
      config = JSON.parse(readFileSync(fd, "utf8"));
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    return setAside(
      error?.code === "ELOOP"
        ? "hooks.json is a symbolic link; it was not read"
        : "hooks.json is not readable JSON",
    );
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return {
      commands: {},
      timeoutS: DEFAULT_TIMEOUT_S,
      problem: "hooks.json is not an object",
    };
  }
  const unknown = Object.keys(config).filter((k) => !KEYS.has(k));
  const commands = {};
  const bad = [];
  for (const name of HOOKS) {
    const value = config[name];
    if (value === undefined) {
      continue;
    }
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((a) => typeof a === "string") &&
      value[0] !== ""
    ) {
      commands[name] = value;
    } else {
      bad.push(name);
    }
  }
  const timeoutS =
    typeof config.timeout_s === "number" &&
    Number.isFinite(config.timeout_s) &&
    config.timeout_s > 0
      ? config.timeout_s
      : DEFAULT_TIMEOUT_S;
  const problems = [
    ...bad.map((n) => `"${n}" must be a non-empty array of strings`),
    ...unknown.map((k) => `unknown key "${k}"`),
  ];
  return {
    commands,
    timeoutS,
    ...(problems.length ? { problem: `hooks.json: ${problems.join("; ")}` } : {}),
  };
}

/**
 * Whether each hook is configured, for `dyno capabilities`: booleans, never
 * a command. `problem` says when the file was set aside.
 */
export function hooksConfigured(dir) {
  const { commands, problem } = readHooks(dir);
  return {
    completion_command: Boolean(commands.completion),
    before_command: Boolean(commands.before),
    after_command: Boolean(commands.after),
    ...(problem ? { problem } : {}),
  };
}

/** The environment variable that names the measurement a hook runs for. */
export const HOOK_HANDLE_ENV = "DYNO_HOOK_HANDLE";

/**
 * Runs one hook. `handle` is the measurement's, given to `completion` as its
 * last argument (to `before` and `after` too, so a reservation can be keyed
 * to it) and in DYNO_HOOK_HANDLE; the command's output goes to `log`, which
 * is the measurement's local log. Returns what is kept in the record: no
 * command, no output.
 *
 * The hook gets the caller's environment without DYNO_MEASUREMENT, so a
 * `dyno` command it runs is never taken for a measurement's own command
 * (which skips the reservation). It runs in a process group of its own
 * (`detached`): a signal to Dyno's group (`measure cancel`, Ctrl-C) doesn't
 * reach a running after-command, and a hook that runs past its time is
 * stopped with its whole group, so nothing it started (a lock waiter run
 * through npx, say) lives on to take a lock later.
 *
 * `run` and `kill` are for tests; they take what spawnSync and
 * process.kill do. `uid` is passed on to readHooks.
 */
export function runHook(
  dir,
  name,
  handle,
  {
    env = process.env,
    log = () => {},
    run = spawnSync,
    kill = process.kill,
    now = () => new Date(),
    uid,
  } = {},
) {
  const { commands, timeoutS, problem } = readHooks(
    dir,
    uid === undefined ? undefined : { uid },
  );
  const command = commands[name];
  if (problem && name === "before") {
    // Fail closed: a reservation the owner meant to take can't be skipped
    // because its file is broken or others can write it. So a hooks.json
    // with any problem refuses every measurement.
    return {
      ran: true,
      ok: false,
      at: now().toISOString(),
      exit_code: null,
      error: "config",
      problem,
    };
  }
  if (!command) {
    return problem
      ? { ran: false, problem, at: now().toISOString() }
      : { ran: false };
  }
  const [program, ...args] = command;
  const at = now().toISOString();
  const inherited = { ...env };
  delete inherited.DYNO_MEASUREMENT;
  const result = run(program, [...args, handle], {
    // No shell: the handle is an argument of its own.
    shell: false,
    env: { ...inherited, [HOOK_HANDLE_ENV]: handle, DYNO_HOOK: name },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
    timeout: timeoutS * 1000,
    killSignal: "SIGKILL",
    encoding: "utf8",
    maxBuffer: 1 << 20,
  });
  const stopped =
    result.error?.code === "ETIMEDOUT" || result.error?.code === "ENOBUFS";
  if (stopped && process.platform !== "win32" && result.pid > 0) {
    // spawnSync killed the command alone; its group goes too.
    try {
      kill(-result.pid, "SIGKILL");
    } catch {
      // The group is already gone.
    }
  }
  const tail = `${result.stdout ?? ""}${result.stderr ?? ""}`.slice(-2000);
  if (tail) {
    log(`${name} command printed:\n${tail}${tail.endsWith("\n") ? "" : "\n"}`);
  }
  const timedOut = result.error?.code === "ETIMEDOUT";
  const ok = !result.error && result.status === 0;
  const outcome = {
    ran: true,
    ok,
    at,
    exit_code: result.status ?? null,
    ...(result.signal ? { signal: result.signal } : {}),
    ...(timedOut ? { timed_out: true, timeout_s: timeoutS } : {}),
    ...(result.error && !timedOut ? { error: result.error.code ?? "spawn" } : {}),
  };
  if (!ok) {
    log(
      `${name} command failed (${timedOut ? `timed out after ${timeoutS} s` : result.error ? (result.error.code ?? "could not start") : result.signal ? `signal ${result.signal}` : `exit ${result.status}`})\n`,
    );
  }
  return outcome;
}

/** The refusal a failed before-command gives, in words and data. */
export function refusalOf(outcome) {
  if (outcome.error === "config") {
    return {
      code: REFUSED_CODE,
      message: `the reservation command was not run: ${outcome.problem}; the measurement was not started`,
      exit_code: null,
    };
  }
  const why = outcome.timed_out
    ? `timed out after ${outcome.timeout_s} s`
    : outcome.error
      ? `could not start (${outcome.error})`
      : outcome.signal
        ? `ended on ${outcome.signal}`
        : `exited ${outcome.exit_code}`;
  return {
    code: REFUSED_CODE,
    message: `the reservation command (hooks.json "before") failed: ${why}; the measurement was not started`,
    exit_code: outcome.exit_code ?? null,
    ...(outcome.signal ? { signal: outcome.signal } : {}),
    ...(outcome.timed_out ? { timed_out: true } : {}),
  };
}

/** Appends to a measurement's local log. */
export const logTo = (file) => (text) => {
  try {
    appendFileSync(file, text);
  } catch {
    // The log is a convenience.
  }
};
