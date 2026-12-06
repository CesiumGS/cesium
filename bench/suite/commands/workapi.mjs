// `dyno suite workapi` (CS-1193): the Work board's API run
// (bench/suite/workApiRun.mjs, CS-704) as a run of dyno's own, so it queues
// like the others. Through `dyno measure start workapi` it waits for a quiet
// machine and for the benchmark run lock, and ends with a completion record
// that names its run. The run itself is the script: this module builds its
// command line from the options, runs it with the lock held, and reads the
// run's id from the last line it prints (`run <stamp>`).
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** The script that measures the board's reads. */
export const WORK_API_RUN = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "workApiRun.mjs",
);

/** The configurations the script knows. */
export const WORK_API_CONFIGS = ["live", "today", "ten-times", "none"];

/**
 * The script's arguments from the command's options: `--configs`, `--cold`,
 * `--warm`, `--note`, `--tag` and `--keep`. Throws an Error naming the
 * option when one is bad, so a measurement is refused before it queues.
 */
export function workApiArgs(opts) {
  const out = [];
  const text = (name) => {
    if (opts[name] === undefined) {
      return undefined;
    }
    if (typeof opts[name] !== "string" || !opts[name].trim()) {
      throw new Error(`--${name} needs a value`);
    }
    return opts[name];
  };
  const whole = (name, min) => {
    const value = text(name);
    if (value === undefined) {
      return;
    }
    const n = Number(value);
    if (!Number.isInteger(n) || n < min) {
      throw new Error(`--${name}: a whole number of at least ${min}`);
    }
    out.push(`--${name}`, String(n));
  };
  const configs = text("configs");
  if (configs !== undefined) {
    const bad = configs.split(",").filter((c) => !WORK_API_CONFIGS.includes(c));
    if (bad.length) {
      throw new Error(
        `--configs ${bad.join(",")}: one of ${WORK_API_CONFIGS.join(", ")}`,
      );
    }
    out.push("--configs", configs);
  }
  whole("cold", 1);
  whole("warm", 0);
  for (const name of ["note", "tag"]) {
    const value = text(name);
    if (value !== undefined) {
      out.push(`--${name}`, value);
    }
  }
  if (opts.keep) {
    out.push("--keep");
  }
  return out;
}

/** The run's id from what the script printed (its last `run <stamp>` line). */
export function runIdFrom(output) {
  const lines = output.split("\n").filter((l) => /^run \S+$/.test(l));
  return lines.length ? lines.at(-1).slice("run ".length) : undefined;
}

/**
 * Runs the script, printing what it prints, and returns { code, run_id }.
 * `spawnFn` stands in for the child process in tests.
 */
export function runWorkApi({
  args,
  env = process.env,
  log = (text) => process.stdout.write(text),
  spawnFn = spawn,
}) {
  return new Promise((resolve) => {
    const child = spawnFn(process.execPath, [WORK_API_RUN, ...args], {
      stdio: ["ignore", "pipe", "inherit"],
      env,
    });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      log(String(chunk));
    });
    child.on("error", (error) => {
      log(`the work API run could not start: ${error.message}\n`);
      resolve({ code: 1, run_id: undefined });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, run_id: runIdFrom(out) });
    });
  });
}
