// The commands the owner sets in Dyno's local configuration (CS-1747): a
// completion command run once when a measurement ends, and reservation
// commands before and after it. Every command here is a small Node script
// the test writes into its own temporary folder; nothing measures, and no
// real hooks.json is read (DYNO_STATE is a temporary folder).
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatch } from "../bench/suite/commands/dispatch.mjs";
import {
  readMeasurement,
  storeDirectory,
  withReservation,
  work,
} from "../bench/suite/commands/measure.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import { readHooks, runHook } from "../bench/suite/hooks.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let state: string;
let scripts: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  state = mkdtempSync(join(tmpdir(), "dyno-hooks-state-"));
  scripts = mkdtempSync(join(tmpdir(), "dyno-hooks-scripts-"));
  env = {
    ...process.env,
    DYNO_STATE: state,
    BENCH_DEVICE_DIR: join(state, "device"),
    DYNO_FAKE: undefined,
    DYNO_MEASUREMENT: undefined,
    DYNO_VIA: undefined,
    DYNO_CALLER: undefined,
  };
});

afterEach(() => {
  rmSync(state, { recursive: true, force: true });
  rmSync(scripts, { recursive: true, force: true });
});

/** A script that appends its arguments, one JSON line, to `<name>.log` and exits `code`. */
function script(name: string, code = 0): string[] {
  const file = join(scripts, `${name}.mjs`);
  writeFileSync(
    file,
    `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(join(scripts, `${name}.log`))}, JSON.stringify(process.argv.slice(2)) + "\\n");
process.exit(${code});
`,
  );
  return [process.execPath, file];
}

/**
 * A script that records, as `<name>.log` does, what the measurement
 * variables it was given say, and exits 0.
 */
function envScript(name: string): string[] {
  const file = join(scripts, `${name}.mjs`);
  writeFileSync(
    file,
    `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(join(scripts, `${name}.log`))}, JSON.stringify([process.env.DYNO_MEASUREMENT ?? null, process.env.DYNO_HOOK_HANDLE ?? null, process.env.DYNO_HOOK ?? null]) + "\\n");
`,
  );
  return [process.execPath, file];
}

/** Whether a process is alive (a signal 0 reaches it). */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Waits until a process is gone, up to `ms`: SIGKILL lands at once, but
 * the orphan is reaped by the system a moment later.
 */
async function goneWithin(pid: number, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (alive(pid)) {
    if (Date.now() > until) {
      return false;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  return true;
}

/** What a script has been called with, one array per call. */
function calls(name: string): string[][] {
  const file = join(scripts, `${name}.log`);
  return existsSync(file)
    ? readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];
}

/** Writes the hooks the fake target reads (its store is under fake/). */
function configure(
  hooks: Record<string, unknown>,
  target: "fake" | "local" = "fake",
) {
  const dir = storeDirectory({ env, fake: target === "fake" });
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "hooks.json");
  writeFileSync(file, JSON.stringify(hooks), { mode: 0o600 });
  chmodSync(file, 0o600);
}

async function json(...argv: string[]): Promise<{ code: number; body: Json }> {
  const out: string[] = [];
  const code = await dispatch([...argv, "--json"], {
    table: TABLE,
    env,
    stdout: (line) => out.push(line),
    stderr: () => {},
  });
  return { code, body: JSON.parse(out.join("\n")) };
}

const start = (...extra: string[]) =>
  json("measure", "start", "suite", "--tier", "quick", "--fake", ...extra);
const status = (handle: string) => json("measure", "status", handle, "--fake");

describe("the completion command", () => {
  it("runs once when a measurement is done, with the handle as its last argument", async () => {
    configure({ completion: [...script("completion"), "--finished"] });
    const { body } = await start("--fake-steps", "1");
    expect(calls("completion")).toEqual([]);
    const done = (await status(body.handle)).body;
    expect(done.state).toBe("done");
    expect(calls("completion")).toEqual([["--finished", body.handle]]);
    expect(done.hooks.completion).toMatchObject({
      ran: true,
      ok: true,
      exit_code: 0,
    });
    // Reading it again does not run it again.
    await status(body.handle);
    expect(calls("completion")).toHaveLength(1);
  });

  it("runs when a measurement fails and when it is canceled", async () => {
    configure({ completion: script("completion") });
    const failed = (
      await start("--fake-steps", "1", "--fake-outcome", "failed")
    ).body;
    expect((await status(failed.handle)).body.state).toBe("failed");
    const canceled = (await start()).body;
    const cancel = await json("measure", "cancel", canceled.handle, "--fake");
    expect(cancel.body).toMatchObject({ canceled: true, state: "canceled" });
    expect(calls("completion")).toEqual([[failed.handle], [canceled.handle]]);
  });

  it("is not run by a shell: nothing in a command's arguments is interpolated", async () => {
    const marker = join(scripts, "interpolated");
    configure({
      completion: [
        ...script("completion"),
        `; touch ${marker}`,
        "$(echo x)",
        "`id`",
      ],
    });
    const { body } = await start("--fake-steps", "1");
    await status(body.handle);
    expect(calls("completion")).toEqual([
      [`; touch ${marker}`, "$(echo x)", "`id`", body.handle],
    ]);
    expect(existsSync(marker)).toBe(false);
  });

  it("records its failure and leaves the outcome alone", async () => {
    configure({ completion: script("completion", 5) });
    const { body } = await start("--fake-steps", "1");
    const done = (await status(body.handle)).body;
    expect(done).toMatchObject({ state: "done", run_id: expect.any(String) });
    expect(done.hooks.completion).toMatchObject({
      ran: true,
      ok: false,
      exit_code: 5,
    });
    expect(done.completion.state).toBe("done");
    // The event line stays.
    const events = readFileSync(
      join(storeDirectory({ env, fake: true }), "events.jsonl"),
      "utf8",
    );
    expect(events.trim().split("\n")).toHaveLength(1);
  });

  it("records a command that can't start", async () => {
    configure({ completion: [join(scripts, "no-such-program")] });
    const { body } = await start("--fake-steps", "1");
    const done = (await status(body.handle)).body;
    expect(done.state).toBe("done");
    expect(done.hooks.completion).toMatchObject({
      ran: true,
      ok: false,
      error: "ENOENT",
    });
  });
});

describe("the reservation commands", () => {
  it("takes before the measurement runs and releases after it ends", async () => {
    configure({ before: script("before"), after: script("after") });
    const { body } = await start("--fake-steps", "1");
    expect(body.state).toBe("running");
    expect(calls("before")).toEqual([[body.handle]]);
    expect(calls("after")).toEqual([]);
    const done = (await status(body.handle)).body;
    expect(done.state).toBe("done");
    expect(calls("after")).toEqual([[body.handle]]);
    expect(done.hooks).toMatchObject({
      before: { ok: true },
      after: { ok: true },
    });
  });

  it("refuses with a structured reason when the before-command fails, and still releases", async () => {
    configure({
      before: script("before", 7),
      after: script("after"),
      completion: script("completion"),
    });
    const { body } = await start();
    expect(body).toMatchObject({
      state: "failed",
      run_id: null,
      refused: { code: "reservation-refused", exit_code: 7 },
    });
    expect(body.refused.message).toContain("exited 7");
    expect(body.completion.refused).toMatchObject({
      code: "reservation-refused",
    });
    expect(calls("after")).toEqual([[body.handle]]);
    expect(calls("completion")).toEqual([[body.handle]]);
  });

  it("goes on to the next queued measurement after a refusal", async () => {
    configure({ before: script("before", 7) });
    const first = (await start()).body;
    configure({});
    const second = (await start("--fake-steps", "1")).body;
    expect(first.state).toBe("failed");
    expect(second.state).toBe("running");
  });

  it("releases when the measurement is canceled", async () => {
    configure({ before: script("before"), after: script("after") });
    const { body } = await start();
    await json("measure", "cancel", body.handle, "--fake");
    expect(calls("after")).toEqual([[body.handle]]);
  });

  it("releases once, whatever ends the measurement", async () => {
    configure({ before: script("before"), after: script("after") });
    const { body } = await start(
      "--fake-steps",
      "1",
      "--fake-outcome",
      "failed",
    );
    await status(body.handle);
    await json("measure", "cancel", body.handle, "--fake");
    expect(calls("before")).toHaveLength(1);
    expect(calls("after")).toHaveLength(1);
  });

  it("runs neither when none is set", async () => {
    const { body } = await start("--fake-steps", "1");
    const done = (await status(body.handle)).body;
    expect(done.state).toBe("done");
    expect(done.hooks).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")(
    "refuses, never skips, when hooks.json can't be trusted",
    async () => {
      configure({ before: script("before"), after: script("after") });
      chmodSync(join(storeDirectory({ env, fake: true }), "hooks.json"), 0o666);
      const { body } = await start();
      expect(body).toMatchObject({
        state: "failed",
        refused: { code: "reservation-refused" },
      });
      expect(body.refused.message).toContain("writable by others");
      expect(calls("before")).toEqual([]);
    },
  );
});

describe("the local worker", () => {
  it("runs the reservation around its command and the completion command at the end", async () => {
    configure(
      {
        before: script("before"),
        after: script("after"),
        completion: script("completion"),
      },
      "local",
    );
    const dir = storeDirectory({ env });
    mkdirSync(join(dir, "measurements"), { recursive: true });
    const handle = "m-test";
    writeFileSync(
      join(dir, "measurements", `${handle}.json`),
      JSON.stringify({
        handle,
        kind: "suite",
        args: [],
        target: "local",
        requested_by: { via: "cli" },
        requested: "2026-01-01T00:00:00.000Z",
        state: "queued",
      }),
    );
    const order: string[] = [];
    const record = await work({
      handle,
      env,
      log: () => {},
      quiet: () => ({ quiet: true, others: false, reasons: [] }),
      runCommand: async () => {
        order.push(`ran after ${calls("before").length} before`);
        return { code: 0, answer: { ok: true, run_id: "r1" } };
      },
    });
    expect(order).toEqual(["ran after 1 before"]);
    expect(record.state).toBe("done");
    expect(calls("after")).toEqual([[handle]]);
    expect(calls("completion")).toEqual([[handle]]);
    expect(readMeasurement(dir, handle).hooks).toMatchObject({
      before: { ok: true },
      after: { ok: true },
      completion: { ok: true },
    });
  });

  it("ends refused, without running its command, when the before-command fails", async () => {
    configure({ before: script("before", 9), after: script("after") }, "local");
    const dir = storeDirectory({ env });
    mkdirSync(join(dir, "measurements"), { recursive: true });
    const handle = "m-refused";
    writeFileSync(
      join(dir, "measurements", `${handle}.json`),
      JSON.stringify({
        handle,
        kind: "lab",
        args: [],
        target: "local",
        requested_by: { via: "cli" },
        requested: "2026-01-01T00:00:00.000Z",
        state: "queued",
      }),
    );
    let ran = false;
    const record = await work({
      handle,
      env,
      log: () => {},
      quiet: () => ({ quiet: true, others: false, reasons: [] }),
      runCommand: async () => {
        ran = true;
        return { code: 0, answer: {} };
      },
    });
    expect(ran).toBe(false);
    expect(record).toMatchObject({
      state: "failed",
      refused: { exit_code: 9 },
    });
    expect(calls("after")).toEqual([[handle]]);
  });
});

describe("a measuring command run from the command line", () => {
  it("runs inside the reservation, and releases after it ends or throws", async () => {
    configure({ before: script("before"), after: script("after") }, "local");
    await expect(
      withReservation({ env, log: () => {}, run: async () => "ok" }),
    ).resolves.toBe("ok");
    await expect(
      withReservation({
        env,
        log: () => {},
        run: async () => {
          throw new Error("the run failed");
        },
      }),
    ).rejects.toThrow("the run failed");
    expect(calls("before")).toHaveLength(2);
    expect(calls("after")).toHaveLength(2);
    expect(calls("after")[0]).toEqual(calls("before")[0]);
  });

  it("is refused (exit 4) with its reason when the before-command fails, and its command never runs", async () => {
    configure({ before: script("before", 3), after: script("after") }, "local");
    let ran = false;
    const error = await withReservation({
      env,
      log: () => {},
      run: async () => {
        ran = true;
      },
    }).catch((e) => e);
    expect(ran).toBe(false);
    expect(error).toMatchObject({
      kind: "refused",
      data: { refused: { code: "reservation-refused", exit_code: 3 } },
    });
    expect(calls("after")).toHaveLength(1);
  });

  it("runs as it is inside a measurement's worker, which holds the reservation", async () => {
    configure({ before: script("before"), after: script("after") }, "local");
    const dir = storeDirectory({ env });
    mkdirSync(join(dir, "measurements"), { recursive: true });
    for (const state of ["running", "waiting-for-lock"]) {
      writeFileSync(
        join(dir, "measurements", `m-${state}.json`),
        JSON.stringify({ handle: `m-${state}`, state }),
      );
      await withReservation({
        env: { ...env, DYNO_MEASUREMENT: `m-${state}` },
        run: async () => "ok",
        log: () => {},
      });
    }
    expect(calls("before")).toEqual([]);
    expect(calls("after")).toEqual([]);
  });

  it("reserves when DYNO_MEASUREMENT names no live measurement", async () => {
    configure({ before: script("before"), after: script("after") }, "local");
    const dir = storeDirectory({ env });
    mkdirSync(join(dir, "measurements"), { recursive: true });
    writeFileSync(
      join(dir, "measurements", "m-done.json"),
      JSON.stringify({ handle: "m-done", state: "done" }),
    );
    for (const handle of ["m-done", "m-none"]) {
      await withReservation({
        env: { ...env, DYNO_MEASUREMENT: handle },
        run: async () => "ok",
        log: () => {},
      });
    }
    expect(calls("before")).toHaveLength(2);
    expect(calls("after")).toHaveLength(2);
  });

  it("gives its hooks a handle made for the run, and never DYNO_MEASUREMENT", async () => {
    configure(
      { before: envScript("before"), after: envScript("after") },
      "local",
    );
    const dir = storeDirectory({ env });
    mkdirSync(join(dir, "measurements"), { recursive: true });
    writeFileSync(
      join(dir, "measurements", "m-done.json"),
      JSON.stringify({ handle: "m-done", state: "done" }),
    );
    await withReservation({
      env: { ...env, DYNO_MEASUREMENT: "m-done" },
      run: async () => "ok",
      log: () => {},
    });
    const [measurement, handle, hook] = calls("before")[0] ?? [];
    expect(measurement).toBeNull();
    expect(handle).toMatch(/^run-[\w-]+$/);
    expect(hook).toBe("before");
    expect(calls("after")).toEqual([[null, handle, "after"]]);
  });

  it("is refused when the before-command runs past its time", async () => {
    configure(
      {
        before: [process.execPath, "-e", "setTimeout(()=>{}, 60000)"],
        after: script("after"),
        timeout_s: 0.3,
      },
      "local",
    );
    let ran = false;
    const error = await withReservation({
      env,
      run: async () => {
        ran = true;
      },
      log: () => {},
    }).catch((e) => e);
    expect(ran).toBe(false);
    expect(error).toMatchObject({
      kind: "refused",
      data: { refused: { code: "reservation-refused", timed_out: true } },
    });
    expect(error.message).toContain("timed out after 0.3 s");
    expect(calls("after")).toHaveLength(1);
  });
});

describe("the dyno entry point", () => {
  const entry = (path: string) =>
    fileURLToPath(new URL(`../${path}`, import.meta.url));

  it.each([
    ["bench/dyno.mjs", ["lab"], 4],
    ["bench/dyno.mjs", ["suite", "run"], 4],
  ] as const)(
    "%s %j runs inside the reservation: refused (exit %i) when the before-command fails",
    (path, argv, code) => {
      configure(
        { before: script("before", 3), after: script("after") },
        "local",
      );
      const result = spawnSync(process.execPath, [entry(path), ...argv], {
        env,
        encoding: "utf8",
        timeout: 60000,
      });
      expect(result.status).toBe(code);
      expect(result.stderr).toContain("the reservation command");
      expect(calls("before")).toHaveLength(1);
      expect(calls("after")).toEqual(calls("before"));
    },
    60000,
  );
});

/** A stand-in for the process: its listeners, and an exit that records. */
function fakeProcess() {
  const emitter = new EventEmitter();
  const exit = vi.fn();
  return { emitter, exit, signals: Object.assign(emitter, { exit }) };
}

describe("a direct run that is interrupted", () => {
  it("releases once on SIGINT and exits 130", async () => {
    configure({ before: script("before"), after: script("after") }, "local");
    const { emitter, exit, signals } = fakeProcess();
    await withReservation({
      env,
      log: () => {},
      signals,
      run: async () => {
        emitter.emit("SIGINT", "SIGINT");
        // The process would be gone; here the run goes on to its end.
        expect(calls("after")).toHaveLength(1);
        return "ok";
      },
    });
    expect(exit).toHaveBeenCalledWith(130);
    expect(calls("after")).toHaveLength(1);
    expect(emitter.listenerCount("SIGINT")).toBe(0);
    expect(emitter.listenerCount("exit")).toBe(0);
  });

  it("leaves the exit to another listener on SIGTERM, and releases on exit", async () => {
    configure({ before: script("before"), after: script("after") }, "local");
    const { emitter, exit, signals } = fakeProcess();
    const other = vi.fn();
    emitter.on("SIGTERM", other);
    await withReservation({
      env,
      log: () => {},
      signals,
      run: async () => {
        emitter.emit("SIGTERM", "SIGTERM");
        emitter.emit("exit", 143);
        return "ok";
      },
    });
    expect(other).toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
    expect(calls("after")).toHaveLength(1);
  });

  it("releases on process.exit, which skips finally", async () => {
    configure({ before: script("before"), after: script("after") }, "local");
    const { emitter, signals } = fakeProcess();
    void withReservation({
      env,
      log: () => {},
      signals,
      run: () => {
        emitter.emit("exit", 1);
        return new Promise(() => {});
      },
    });
    await new Promise((r) => setImmediate(r));
    expect(calls("after")).toHaveLength(1);
  });

  it.skipIf(process.platform === "win32").each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
  ] as const)(
    "a real process still releases on %s and exits %i",
    async (signal, code) => {
      configure({ before: script("before"), after: script("after") }, "local");
      const runner = join(scripts, "runner.mjs");
      writeFileSync(
        runner,
        `import { withReservation } from ${JSON.stringify(new URL("../bench/suite/commands/measure.mjs", import.meta.url).href)};
await withReservation({
  log: () => {},
  run: () => new Promise(() => {
    setInterval(() => {}, 1000);
    process.stdout.write("measuring\\n");
  }),
});
`,
      );
      const child = spawn(process.execPath, [runner], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      await new Promise<void>((resolve, reject) => {
        child.stdout.on("data", (chunk) => {
          if (String(chunk).includes("measuring")) {
            resolve();
          }
        });
        child.on("exit", () => reject(new Error("it ended before measuring")));
      });
      expect(calls("before")).toHaveLength(1);
      expect(calls("after")).toEqual([]);
      const exited = new Promise<number | null>((resolve) =>
        child.on("exit", (status) => resolve(status)),
      );
      child.kill(signal);
      expect(await exited).toBe(code);
      expect(calls("after")).toEqual(calls("before"));
    },
    30000,
  );
});

describe("the configuration", () => {
  it("shows in `dyno capabilities` which are set, never the commands", async () => {
    const before = (await json("capabilities", "--fake")).body.hooks;
    expect(before).toMatchObject({
      completion_command: false,
      before_command: false,
      after_command: false,
    });
    const secret = "reserve-the-machine-secret-word";
    configure({
      completion: [...script("completion"), secret],
      before: [...script("before"), secret],
    });
    const { body } = await json("capabilities", "--fake");
    expect(body.hooks).toMatchObject({
      completion_command: true,
      before_command: true,
      after_command: false,
    });
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(JSON.stringify(body)).not.toContain(scripts);
  });

  it("names a file it set aside, without its contents", async () => {
    const dir = storeDirectory({ env, fake: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "hooks.json"), "{ not json", { mode: 0o600 });
    const { body } = await json("capabilities", "--fake");
    expect(body.hooks.problem).toBe("hooks.json is not readable JSON");
  });

  it("takes argument arrays only, and says what it can't read", () => {
    configure({
      completion: "notify --now",
      before: [],
      after: ["release", 7],
      shell: "x",
    });
    const read = readHooks(storeDirectory({ env, fake: true }));
    expect(read.commands).toEqual({});
    expect(read.problem).toContain(
      '"completion" must be a non-empty array of strings',
    );
    expect(read.problem).toContain('"before"');
    expect(read.problem).toContain('"after"');
    expect(read.problem).toContain('unknown key "shell"');
  });

  it.skipIf(process.platform === "win32")(
    "stops a command that runs past its time with its whole group",
    async () => {
      const pidFile = join(scripts, "grandchild.pid");
      const leader = join(scripts, "leader.mjs");
      writeFileSync(
        leader,
        `import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
const grandchild = spawn(process.execPath, ["-e", "setTimeout(()=>{}, 120000)"], { stdio: "ignore" });
writeFileSync(${JSON.stringify(pidFile)}, String(grandchild.pid));
setTimeout(() => {}, 120000);
`,
      );
      configure({ completion: [process.execPath, leader], timeout_s: 3 });
      const outcome = runHook(
        storeDirectory({ env, fake: true }),
        "completion",
        "h-1",
        { env },
      );
      expect(outcome).toMatchObject({ ran: true, ok: false, timed_out: true });
      const pid = Number(readFileSync(pidFile, "utf8"));
      expect(pid).toBeGreaterThan(0);
      expect(await goneWithin(pid, 5000)).toBe(true);
    },
    30000,
  );

  it("kills the timed-out command's process group, not only its pid", () => {
    configure({ completion: ["anything"] });
    const kill = vi.fn();
    const run = vi.fn((..._args: unknown[]) => ({
      pid: 4242,
      status: null,
      signal: "SIGKILL",
      stdout: "",
      stderr: "",
      error: Object.assign(new Error("timed out"), { code: "ETIMEDOUT" }),
    }));
    const outcome = runHook(
      storeDirectory({ env, fake: true }),
      "completion",
      "h-1",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { env, run: run as any, kill },
    );
    expect(outcome).toMatchObject({ timed_out: true });
    expect(run.mock.calls[0]?.[2]).toMatchObject({ detached: true });
    expect(kill).toHaveBeenCalledWith(-4242, "SIGKILL");
  });

  it("stops a command that runs past its time and records it", () => {
    configure({
      completion: [process.execPath, "-e", "setTimeout(()=>{}, 60000)"],
      timeout_s: 0.2,
    });
    const outcome = runHook(
      storeDirectory({ env, fake: true }),
      "completion",
      "h-1",
      { env },
    );
    expect(outcome).toMatchObject({ ran: true, ok: false, timed_out: true });
  });

  it("is not set in a fresh store", () => {
    // No hooks.json in a fresh store: nothing runs.
    expect(readHooks(state)).toEqual({ commands: {}, timeoutS: 60 });
  });
});

describe.skipIf(process.platform === "win32")(
  "whether hooks.json is trusted",
  () => {
    const dir = () => storeDirectory({ env, fake: true });

    it("refuses a symbolic link, even to a file the owner wrote", () => {
      const real = join(scripts, "real-hooks.json");
      writeFileSync(real, JSON.stringify({ before: script("before") }), {
        mode: 0o600,
      });
      mkdirSync(dir(), { recursive: true });
      symlinkSync(real, join(dir(), "hooks.json"));
      const read = readHooks(dir());
      expect(read.commands).toEqual({});
      expect(read.problem).toContain("symbolic link");
      const outcome = runHook(dir(), "before", "h-1", { env });
      expect(outcome).toMatchObject({ ok: false, error: "config" });
      expect(calls("before")).toEqual([]);
    });

    it("refuses a file that belongs to another user", () => {
      configure({ before: script("before") });
      const other = (process.getuid?.() ?? 0) + 1;
      const read = readHooks(dir(), { uid: other });
      expect(read.commands).toEqual({});
      expect(read.problem).toContain("belongs to another user");
      expect(
        runHook(dir(), "before", "h-1", { env, uid: other }),
      ).toMatchObject({ ok: false, error: "config" });
      expect(calls("before")).toEqual([]);
      // Its own owner's is read.
      expect(readHooks(dir()).commands.before).toBeDefined();
    });

    it("refuses a file in a folder others can write", () => {
      configure({ before: script("before") });
      chmodSync(dir(), 0o777);
      const read = readHooks(dir());
      expect(read.commands).toEqual({});
      expect(read.problem).toContain("folder");
    });

    it("refuses every measurement when the file has a problem, not only one that sets before", async () => {
      configure({ completion: script("completion"), unknown: true });
      const { body } = await start();
      expect(body).toMatchObject({
        state: "failed",
        refused: { code: "reservation-refused" },
      });
      expect(body.refused.message).toContain('unknown key "unknown"');
    });
  },
);
