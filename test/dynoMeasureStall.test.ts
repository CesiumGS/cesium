// CS-1757: a measurement's command finds its own record whatever its working
// tree and its own DYNO_STATE, and a command that stalls is stopped, frees
// the benchmark run lock and ends the measurement as failed. Hermetic: git
// worktrees of a scratch repository, fake children and fake timers, and a
// child that only holds the run lock; no browser, no GPU, no real suite run.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import {
  DEFAULT_STALL_S,
  commandEnv,
  MEASUREMENT_STORE_ENV,
  measurementStore,
  readMeasurement,
  stallBoundMs,
  superviseCommand,
  work,
} from "../bench/suite/commands/measure.mjs";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "dyno-stall-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const MEASURE = join(process.cwd(), "bench/suite/commands/measure.mjs");
const TOKEN = join(process.cwd(), "bench/suite/headlessToken.mjs");
const RUN_LOCK = join(process.cwd(), "bench/suite/runLock.mjs");

// Git without the caller's repository, signing or configuration.
const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
);
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@localhost", ...args],
    { cwd, env: gitEnv, stdio: ["ignore", "pipe", "pipe"] },
  );

/** Writes a measurement waiting for the run lock into a store. */
function recordIn(store: string, handle: string, state = "waiting-for-lock") {
  mkdirSync(join(store, "measurements"), { recursive: true });
  writeFileSync(
    join(store, "measurements", `${handle}.json`),
    JSON.stringify({
      api_version: 1,
      handle,
      kind: "suite",
      args: [],
      target: "local",
      requested_by: { via: "cli" },
      requested: new Date().toISOString(),
      state,
      waiting_for_lock_since: new Date().toISOString(),
    }),
  );
}

describe("a measurement's command finds its record from any worktree", () => {
  const main = join(scratch, "main");
  const second = join(scratch, "second");
  const store = join(scratch, "store");
  const script = join(scratch, "mark.mjs");

  beforeAll(() => {
    mkdirSync(main);
    git(main, "init", "-q", "-b", "main");
    git(main, "commit", "-q", "--allow-empty", "-m", "start");
    git(main, "worktree", "add", "-q", "--detach", second);
    // What suite.mjs does before it takes the lock: the run isolates its
    // DYNO_STATE (isolateTokenStore), then marks its measurement running.
    writeFileSync(
      script,
      `import { isolateTokenStore } from ${JSON.stringify(TOKEN)};
import { markMeasurementRunning } from ${JSON.stringify(MEASURE)};
isolateTokenStore();
try {
  const record = await markMeasurementRunning({ handle: process.argv[2], waitMs: 0 });
  console.log(record.state);
} catch (error) {
  console.log("error: " + error.message);
}
`,
    );
  });

  const markFrom = (cwd: string, handle: string, env: object) =>
    execFileSync(process.execPath, [script, handle], {
      cwd,
      env: { ...gitEnv, ...env },
      encoding: "utf8",
    }).trim();

  it("marks itself running from a second worktree, though the run isolated its DYNO_STATE", () => {
    recordIn(store, "m-second");
    const state = markFrom(second, "m-second", {
      DYNO_STATE: store,
      [MEASUREMENT_STORE_ENV]: store,
    });
    expect(state).toBe("running");
    expect(readMeasurement(store, "m-second").state).toBe("running");
  });

  it("without the worker's store it looked in the isolated folder and found nothing", () => {
    recordIn(store, "m-lost");
    const state = markFrom(second, "m-lost", { DYNO_STATE: store });
    expect(state).toBe("error: no measurement m-lost");
  });

  it("reads the worker's store first, and DYNO_STATE otherwise", () => {
    expect(
      measurementStore({
        env: { [MEASUREMENT_STORE_ENV]: "/a", DYNO_STATE: "/b" },
      }),
    ).toBe("/a");
    expect(measurementStore({ env: { DYNO_STATE: "/b" } })).toBe("/b");
  });

  it("the worker hands its store to the command it runs", () => {
    const env = commandEnv(
      { handle: "m-x", requested_by: { via: "caller", caller: "c" } },
      { DYNO_STATE: store },
    );
    expect(env).toMatchObject({
      DYNO_MEASUREMENT: "m-x",
      [MEASUREMENT_STORE_ENV]: store,
    });
  });
});

/** A child that prints on stdout and stderr and ends when told. */
function fakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    kill: Mock<(signal?: NodeJS.Signals) => boolean>;
  };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = vi.fn<(signal?: NodeJS.Signals) => boolean>();
  return child;
}

/** Whether a process is still running. */
function running(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("a stalled command is stopped", () => {
  // Real children and any grandchild they started, ended even when an
  // assertion fails before the stall does it.
  const started: ChildProcess[] = [];
  const grandchildren: number[] = [];
  afterEach(() => {
    vi.useRealTimers();
    for (const child of started.splice(0)) {
      try {
        if (child.pid) {
          process.kill(-child.pid, "SIGKILL");
        }
      } catch {
        // Not a group leader, or gone.
      }
      child.kill("SIGKILL");
    }
    for (const pid of grandchildren.splice(0)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Gone.
      }
    }
  });

  it("outlasts the longest silent phase: a 30 minute build then a 60 minute Vitest run", () => {
    expect(DEFAULT_STALL_S).toBeGreaterThan((30 + 60) * 60);
  });

  it("is stopped after the bound with no output, then killed if it ignores SIGTERM", async () => {
    vi.useFakeTimers();
    const child = fakeChild();
    const lines: string[] = [];
    const done = superviseCommand(child, {
      log: (text) => lines.push(text),
      stallMs: 60_000,
      graceMs: 5_000,
    });
    vi.advanceTimersByTime(59_000);
    expect(child.kill).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(child.kill).toHaveBeenCalledWith("SIGTERM");
    vi.advanceTimersByTime(5_000);
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    child.emit("exit", null);
    const result = await done;
    expect(result.code).toBe(1);
    expect(result.stalled).toMatch(/printed nothing for 60 s and is stalled/);
    expect(lines.join("")).toMatch(/^failed: its command printed nothing/);
  });

  it("is left alone while it prints, on either stream", async () => {
    vi.useFakeTimers();
    const child = fakeChild();
    const done = superviseCommand(child, { log: () => {}, stallMs: 60_000 });
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(50_000);
      (i % 2 ? child.stdout : child.stderr).emit("data", "x");
    }
    expect(child.kill).not.toHaveBeenCalled();
    child.emit("exit", 0);
    expect(await done).toEqual({ code: 0, out: "xxxxx", stalled: undefined });
  });

  it("has no bound when it is 0, and reads DYNO_MEASURE_STALL_S", async () => {
    vi.useFakeTimers();
    const child = fakeChild();
    const done = superviseCommand(child, { log: () => {}, stallMs: 0 });
    vi.advanceTimersByTime(24 * 3600 * 1000);
    expect(child.kill).not.toHaveBeenCalled();
    child.emit("exit", 0);
    await done;
    expect(stallBoundMs({})).toBe(DEFAULT_STALL_S * 1000);
    expect(stallBoundMs({ DYNO_MEASURE_STALL_S: "90" })).toBe(90_000);
    expect(stallBoundMs({ DYNO_MEASURE_STALL_S: "0" })).toBe(0);
    expect(stallBoundMs({ DYNO_MEASURE_STALL_S: "soon" })).toBe(0);
  });

  it("frees the benchmark run lock a real holder keeps: a child that takes it and waits", async () => {
    const lockFile = join(scratch, "bench.lock");
    const holder = join(scratch, "hold.mjs");
    writeFileSync(
      holder,
      `import { acquireRunLock } from ${JSON.stringify(RUN_LOCK)};
await acquireRunLock({ file: process.argv[2], info: { command: "stalled" } });
console.log("holding");
setInterval(() => {}, 1 << 30);
`,
    );
    const child = spawn(process.execPath, [holder, lockFile], {
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    started.push(child);
    // Only the bound's timers are fake: the child's own startup is real.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ready = new Promise<void>((resolve) =>
      child.stdout.once("data", () => resolve()),
    );
    const done = superviseCommand(child, { log: () => {}, stallMs: 60_000 });
    await ready;
    expect(existsSync(lockFile)).toBe(true);
    vi.advanceTimersByTime(60_000);
    const result = await done;
    expect(result.stalled).toBeDefined();
    expect(existsSync(lockFile)).toBe(false);
  });

  it("stops the command's whole group: a grandchild that ignores SIGTERM goes too", async () => {
    const script = join(scratch, "group.mjs");
    writeFileSync(
      script,
      `import { spawn } from "node:child_process";
process.on("SIGTERM", () => {});
const grandchild = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1 << 30)"], { stdio: "ignore" });
console.log(grandchild.pid);
setInterval(() => {}, 1 << 30);
`,
    );
    const child = spawn(process.execPath, [script], {
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    started.push(child);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ready = new Promise<number>((resolve) =>
      child.stdout.once("data", (chunk) => resolve(Number(String(chunk)))),
    );
    const done = superviseCommand(child, {
      log: () => {},
      stallMs: 60_000,
      graceMs: 5_000,
    });
    const grandchild = await ready;
    grandchildren.push(grandchild);
    expect(running(grandchild)).toBe(true);
    vi.advanceTimersByTime(60_000);
    vi.advanceTimersByTime(5_000);
    const result = await done;
    expect(result.stalled).toBeDefined();
    // Signals are delivered by the time the leader's exit is seen.
    await vi.waitFor(() => expect(running(grandchild)).toBe(false), {
      timeout: 5_000,
    });
    expect(running(child.pid!)).toBe(false);
  });

  it("ends the measurement as failed, with the reason in its record", async () => {
    const store = join(scratch, "work-store");
    recordIn(store, "m-stalled", "queued");
    const reason = "its command printed nothing for 60 s and is stalled";
    const record = await work({
      handle: "m-stalled",
      env: { DYNO_STATE: store },
      pollMs: 1,
      log: () => {},
      quiet: () => ({ quiet: true, reasons: [] }),
      runCommand: async () => ({ code: 1, answer: {}, stalled: reason }),
    });
    expect(record.state).toBe("failed");
    expect(readMeasurement(store, "m-stalled")).toMatchObject({
      state: "failed",
      error: reason,
    });
    // Even a command that was stopped with an exit code of 0 is failed.
    recordIn(store, "m-zero", "queued");
    const zero = await work({
      handle: "m-zero",
      env: { DYNO_STATE: store },
      pollMs: 1,
      log: () => {},
      quiet: () => ({ quiet: true, reasons: [] }),
      runCommand: async () => ({ code: 0, answer: {}, stalled: reason }),
    });
    expect(zero.state).toBe("failed");
  });
});

describe("a measurement's command ends when its command does", () => {
  const dyno = join(process.cwd(), "bench/dyno.mjs");
  const run = (extra: object) =>
    spawn(process.execPath, [dyno, "measure", "list", "--fake", "--json"], {
      env: { ...gitEnv, DYNO_STATE: join(scratch, "exit-store"), ...extra },
      stdio: ["ignore", "pipe", "pipe"],
    });

  it("prints its whole answer and exits with its code", async () => {
    const child = run({ DYNO_MEASUREMENT: "m-any" });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    const code = await new Promise((resolve) => child.on("exit", resolve));
    expect(code).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ ok: true });
  });
});
