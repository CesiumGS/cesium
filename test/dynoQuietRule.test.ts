// Dyno's quiet rule (CS-1179): foreground and background CPU read from
// thread priorities, the GPU's busy share read from IOAccelerator, the
// fallback to the load average where the CPU can't be split, and the exit
// codes that gates read. Every machine here is fake `ps`, `ioreg` and
// `pmset` output; nothing reads this machine.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT, dispatch } from "../bench/suite/commands/dispatch.mjs";
import {
  measureStatus,
  quietGate,
  readMeasurement,
  work,
} from "../bench/suite/commands/measure.mjs";
import {
  machineConditions,
  quietBars,
} from "../bench/suite/commands/status.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import {
  cpuSplit,
  gpuBusy,
  machineState,
  parseGpuBusy,
  parseThreadPriorities,
} from "../bench/suite/telemetry.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// `ps -M -A` as macOS prints it: a process's first line has USER, TT and
// COMMAND; its other threads' lines don't. The command names hold digits
// and capitals that must not be read as figures.
const PS = [
  "USER               PID   TT   %CPU STAT PRI     STIME     UTIME COMMAND",
  "root                 1   ??    0.0 S    31T   0:00.71   0:00.00 /sbin/launchd",
  "                     1         0.3 S    37T   0:00.24   0:00.04",
  "me               39044   ??   10.0 S    31T   0:00.15   0:00.11 /System/corespotlightd 2 S 31T 0:00.00 0:00.00",
  "                 39044        83.2 R     4T   0:00.43   0:09.65",
  "                 39044        12.8 S     4T   0:00.34   0:09.09",
  "                 39044         4.0 S    20T   0:00.06   0:01.98",
  "me                 777 s001   50.0 R+   46T 123:45.67 10:00.00 node bench/dyno.mjs",
  "_mdns              802   ??    1.7 Ss    4T   0:01.00   0:02.00 /usr/sbin/mDNSResponder",
].join("\n");

const IOREG = [
  "+-o AGXAcceleratorG14X  <class AGXAcceleratorG14X, id 0x1001>",
  '    "PerformanceStatistics" = {"Device Utilization %"=12}',
  "+-o AGXAcceleratorG14X  <class AGXAcceleratorG14X, id 0x1000>",
  '    "PerformanceStatistics" = {"Tiler Utilization %"=71,"Device Utilization %"=73,"Renderer Utilization %"=70}',
].join("\n");

/** A machine's command output, built from its figures. */
function machine({
  foreground = 0.4,
  background = 0.2,
  gpu = 3 as number | null,
  power = "AC Power",
} = {}) {
  const thread = (cores: number, pri: number) =>
    `             5        ${(cores * 100).toFixed(1)} R    ${pri}T   0:00.01   0:00.01`;
  return (file: string) =>
    file === "ps"
      ? [PS.split("\n")[0], thread(foreground, 31), thread(background, 4)].join(
          "\n",
        )
      : file === "ioreg"
        ? gpu === null
          ? "+-o AGXAccelerator"
          : `"PerformanceStatistics" = {"Device Utilization %"=${gpu}}`
        : file === "pmset"
          ? `Now drawing from '${power}'\nCPU_Speed_Limit = 100`
          : undefined;
}

const conditions = (
  run: (file: string, args: string[]) => string | undefined,
  options: { env?: Record<string, string | undefined>; os?: string } = {},
) =>
  machineConditions({
    env: {},
    os: "darwin",
    run,
    load: () => [4, 4, 4],
    cores: 8,
    gapMs: 0,
    sleep: () => {},
    ...options,
  });

describe("the CPU, split by thread priority", () => {
  it("sums each thread's %CPU into foreground (above priority 4) and background", () => {
    expect(parseThreadPriorities(PS)).toEqual({
      // 0.0 + 0.3 + 10.0 + 4.0 + 50.0 percent above priority 4;
      foregroundCores: 0.64,
      // 83.2 + 12.8 + 1.7 at priority 4.
      backgroundCores: 0.98,
      threads: 8,
    });
  });

  it("finds nothing in output that isn't ps's", () => {
    expect(parseThreadPriorities("")).toBeUndefined();
    expect(parseThreadPriorities(undefined)).toBeUndefined();
    expect(parseThreadPriorities("ps: illegal option -- M")).toBeUndefined();
  });

  it("reads ps only on macOS", () => {
    const asked: string[] = [];
    const run = (file: string, args: string[]) => {
      asked.push(`${file} ${args.join(" ")}`);
      return PS;
    };
    expect(cpuSplit({ os: "linux", run })).toBeUndefined();
    expect(cpuSplit({ os: "win32", run })).toBeUndefined();
    expect(asked).toEqual([]);
    expect(cpuSplit({ os: "darwin", run })?.backgroundCores).toBe(0.98);
    expect(asked).toEqual(["ps -M -A"]);
  });
});

describe("the GPU's busy share", () => {
  it("reads Device Utilization %, the highest of several accelerators", () => {
    expect(parseGpuBusy(IOREG)).toBe(73);
    expect(parseGpuBusy('"Tiler Utilization %"=50')).toBeUndefined();
    expect(parseGpuBusy(undefined)).toBeUndefined();
  });

  it("asks ioreg for IOAccelerator, only on macOS", () => {
    const asked: string[] = [];
    const run = (file: string, args: string[]) => {
      asked.push(`${file} ${args.join(" ")}`);
      return IOREG;
    };
    expect(gpuBusy({ os: "linux", run })).toBeUndefined();
    expect(gpuBusy({ os: "darwin", run })).toBe(73);
    expect(asked).toEqual(["ioreg -r -d 1 -c IOAccelerator"]);
  });

  it("is kept in a run's machine state, with the CPU split", () => {
    expect(
      machineState({ os: "darwin", run: machine(), load: () => [1, 1, 1] }),
    ).toMatchObject({
      cpu: { foregroundCores: 0.4, backgroundCores: 0.2 },
      gpuBusyPercent: 3,
    });
  });
});

describe("the quiet rule", () => {
  it("lets light background CPU through: an indexer on one core leaves the machine quiet", () => {
    const c = conditions(machine({ background: 1 }));
    expect(c.quiet_enough).toBe(true);
    expect(c.cpu).toMatchObject({
      read: "thread priorities (ps -M -A)",
      foreground_cores: 0.4,
      foreground_per_core: 0.05,
      background_cores: 1,
      background_per_core: 0.13,
      background_quiet_below: 0.2,
      background_counted: true,
    });
    // The load average (4 per 8 cores) is reported, not counted.
    expect(c.load).toMatchObject({ per_core: 0.5, counted: false });
  });

  it("counts heavy background CPU on its own bar, the noise test's level", () => {
    const c = conditions(machine({ background: 4 }));
    expect(c.quiet_enough).toBe(false);
    expect(c.reasons).toEqual([
      "background CPU 4 cores on 8 (0.5 per core, quiet below 0.2)",
    ]);
  });

  it("counts foreground CPU against its bar", () => {
    const c = conditions(machine({ foreground: 2 }));
    expect(c.quiet_enough).toBe(false);
    expect(c.reasons).toEqual([
      "foreground CPU 2 cores on 8 (0.25 per core, quiet below 0.2)",
    ]);
  });

  it("counts a busy GPU on its own bar", () => {
    const c = conditions(machine({ gpu: 40 }));
    expect(c.quiet_enough).toBe(false);
    expect(c.gpu).toMatchObject({ busy_percent: 40, quiet_below: 15 });
    expect(c.reasons).toEqual(["GPU 40% busy (quiet below 15%)"]);
  });

  it("says so when the GPU driver doesn't report its busy share", () => {
    const c = conditions(machine({ gpu: null }));
    expect(c.quiet_enough).toBe(true);
    expect(c.gpu.busy_percent).toBeNull();
    expect(c.gpu.note).toMatch(/didn't report Device Utilization %/);
  });

  it("moves the background bar with DYNO_QUIET_BACKGROUND, and off stops counting it", () => {
    const higher = conditions(machine({ background: 4 }), {
      env: { DYNO_QUIET_BACKGROUND: "0.6" },
    });
    expect(higher.quiet_enough).toBe(true);
    const off = conditions(machine({ background: 6 }), {
      env: { DYNO_QUIET_BACKGROUND: "off" },
    });
    expect(off.quiet_enough).toBe(true);
    expect(off.cpu).toMatchObject({
      background_cores: 6,
      background_quiet_below: null,
      background_counted: false,
    });
  });

  it("averages its readings, so one jump doesn't decide", () => {
    const figures = [3, 0.4, 0.4, 0.4];
    const gpu = [40, 2, 2, 2];
    let reading = 0;
    const run = (file: string, args: string[]) => {
      const out = machine({ foreground: figures[reading], gpu: gpu[reading] })(
        file,
      );
      // Each reading asks ps, then ioreg.
      if (file === "ioreg") {
        reading++;
      }
      return out ?? args.join(" ");
    };
    const c = conditions(run);
    expect(reading).toBe(4);
    expect(c.cpu).toMatchObject({ readings: 4, foreground_cores: 1.05 });
    // 40, 2, 2 and 2 percent: 11.5, rounded.
    expect(c.gpu).toMatchObject({ readings: 4, busy_percent: 12 });
    expect(c.quiet_enough).toBe(true);
  });

  it("names its bars as settings, and ignores values that aren't numbers", () => {
    expect(quietBars({})).toEqual({
      foreground: 0.2,
      background: 0.2,
      gpu: 15,
      load: 0.3,
    });
    expect(
      quietBars({
        DYNO_QUIET_FOREGROUND: "0.1",
        DYNO_QUIET_BACKGROUND: "0.5",
        DYNO_QUIET_GPU: "abc",
        DYNO_QUIET_LOAD: "-1",
      }),
    ).toEqual({ foreground: 0.1, background: 0.5, gpu: 15, load: 0.3 });
  });

  it("falls back to the load average where the CPU can't be split, and says so", () => {
    const run = () => undefined;
    const busy = conditions(run, { os: "linux" });
    expect(busy.cpu).toEqual({
      read: null,
      note: "this platform's CPU isn't split by priority: the load average decides",
    });
    expect(busy.load).toMatchObject({ per_core: 0.5, counted: true });
    expect(busy.gpu.note).toMatch(/isn't read on this platform/);
    expect(busy.reasons).toEqual([
      "load 4 on 8 cores (0.5 per core, quiet below 0.3)",
    ]);
    const quiet = conditions(run, {
      os: "linux",
      env: { DYNO_QUIET_LOAD: "0.6" },
    });
    expect(quiet.quiet_enough).toBe(true);
    // Windows has no load average: the CPU isn't checked, and that is said.
    const windows = conditions(run, { os: "win32" });
    expect(windows.quiet_enough).toBe(true);
    expect(windows.cpu.note).toMatch(/no load average: CPU isn't checked/);
  });

  it("still refuses on battery power", () => {
    const c = conditions(machine({ power: "Battery Power" }));
    expect(c.reasons).toEqual(["on battery power"]);
  });

  it("takes one reading while a measurement runs", () => {
    let asked = 0;
    const run = (file: string) => {
      if (file === "ps") {
        asked++;
      }
      return machine()(file);
    };
    const c = machineConditions({
      env: {},
      os: "darwin",
      run,
      load: () => [1, 1, 1],
      cores: 8,
      gapMs: 0,
      sleep: () => {},
      measuring: true,
    });
    expect(asked).toBe(1);
    expect(c.cpu.readings).toBe(1);
  });
});

describe("the waiter's gate", () => {
  const status = (
    quietEnough: boolean,
    current: { handle?: string } | null = null,
  ) => ({
    current,
    machine: {
      quiet_enough: quietEnough,
      reasons: quietEnough ? [] : ["GPU 40% busy (quiet below 15%)"],
      cpu: { foreground_cores: 0.4 },
    },
  });

  it("lets the measurement start only on a machine the quiet rule calls quiet", () => {
    expect(quietGate(status(false), "m-1")).toEqual({
      quiet: false,
      others: false,
      reasons: ["GPU 40% busy (quiet below 15%)"],
      machine: status(false).machine,
    });
    const open = quietGate(status(true), "m-1");
    expect(open.quiet).toBe(true);
    // The figures it starts beside, for machine_at_start.
    expect(open.machine).toMatchObject({ cpu: { foreground_cores: 0.4 } });
  });

  it("waits behind another measurement, not behind its own", () => {
    expect(quietGate(status(true, { handle: "m-2" }), "m-1")).toMatchObject({
      quiet: false,
      others: true,
    });
    expect(quietGate(status(true, { handle: "m-1" }), "m-1")).toMatchObject({
      quiet: true,
      others: false,
    });
  });
});

describe("what gates read", () => {
  let state: string;
  let env: Record<string, string | undefined>;
  beforeEach(() => {
    state = mkdtempSync(join(tmpdir(), "dyno-quiet-"));
    env = {
      ...process.env,
      DYNO_STATE: state,
      DYNO_FAKE: undefined,
      DYNO_FAKE_STALE: undefined,
      DYNO_FAKE_FOREGROUND: undefined,
      DYNO_FAKE_BACKGROUND: undefined,
      DYNO_FAKE_GPU: undefined,
      DYNO_QUIET_FOREGROUND: undefined,
      DYNO_QUIET_BACKGROUND: undefined,
      DYNO_QUIET_GPU: undefined,
    };
  });
  afterEach(() => rmSync(state, { recursive: true, force: true }));

  async function json(
    ...argv: string[]
  ): Promise<{ code: number; body: Json }> {
    const out: string[] = [];
    const code = await dispatch([...argv, "--json"], {
      table: TABLE,
      env,
      stdout: (line) => out.push(line),
      stderr: () => {},
    });
    return { code, body: JSON.parse(out.join("\n")) };
  }

  it("status --exit-code: 0 when quiet, 4 while a measurement waits or runs", async () => {
    expect((await json("status", "--fake", "--exit-code")).code).toBe(EXIT.ok);
    await json("measure", "start", "suite", "--fake-wait", "2", "--fake");
    const waiting = await json("status", "--fake", "--exit-code");
    expect(waiting.body.state).toBe("waiting-for-quiet");
    expect(waiting.code).toBe(EXIT.refused);
    // Without the flag, status reports and exits 0, as before.
    expect((await json("status", "--fake")).code).toBe(EXIT.ok);
  });

  it("measure start --no-queue follows the rule: light background load is let through; foreground, GPU and heavy background load refused", async () => {
    env.DYNO_FAKE_BACKGROUND = "1";
    const through = await json(
      "measure",
      "start",
      "suite",
      "--no-queue",
      "--fake",
    );
    expect(through.code).toBe(EXIT.ok);
    await json("measure", "cancel", through.body.handle, "--fake");

    env.DYNO_FAKE_FOREGROUND = "3";
    const cpu = await json("measure", "start", "suite", "--no-queue", "--fake");
    expect(cpu.code).toBe(EXIT.refused);
    expect(JSON.stringify(cpu.body)).toMatch(/foreground CPU 3 cores on 8/);

    env.DYNO_FAKE_FOREGROUND = undefined;
    env.DYNO_FAKE_GPU = "60";
    const gpu = await json("measure", "start", "suite", "--no-queue", "--fake");
    expect(gpu.code).toBe(EXIT.refused);
    expect(JSON.stringify(gpu.body)).toMatch(/GPU 60% busy/);

    env.DYNO_FAKE_GPU = undefined;
    env.DYNO_FAKE_BACKGROUND = "6";
    const bg = await json("measure", "start", "suite", "--no-queue", "--fake");
    expect(bg.code).toBe(EXIT.refused);
    expect(JSON.stringify(bg.body)).toMatch(/background CPU 6 cores on 8/);
  });

  it("a measurement's record keeps the figures it started beside", async () => {
    mkdirSync(join(state, "measurements"), { recursive: true });
    writeFileSync(
      join(state, "measurements", "m-test.json"),
      JSON.stringify({
        api_version: 1,
        handle: "m-test",
        kind: "suite",
        args: [],
        target: "local",
        requested_by: { via: "cli" },
        requested: new Date().toISOString(),
        state: "queued",
      }),
    );
    const figures = conditions(machine({ background: 3 }));
    await work({
      handle: "m-test",
      env,
      pollMs: 1,
      log: () => {},
      quiet: () => ({ quiet: true, reasons: [], machine: { ...figures } }),
      runCommand: async () => ({ code: 0, answer: { ok: true } }),
    });
    expect(readMeasurement(state, "m-test").machine_at_start).toMatchObject({
      cpu: { foreground_cores: 0.4, background_cores: 3 },
      gpu: { busy_percent: 3 },
    });
  });
  it("the waiter runs only once the quiet rule says quiet, and keeps its figures", async () => {
    mkdirSync(join(state, "measurements"), { recursive: true });
    writeFileSync(
      join(state, "measurements", "m-wait.json"),
      JSON.stringify({
        api_version: 1,
        handle: "m-wait",
        kind: "suite",
        args: [],
        target: "local",
        requested_by: { via: "cli" },
        requested: new Date().toISOString(),
        state: "queued",
      }),
    );
    const busy = conditions(machine({ gpu: 40 }));
    const calm = conditions(machine({ background: 1 }));
    let polls = 0;
    const seen: string[] = [];
    await work({
      handle: "m-wait",
      env,
      pollMs: 1,
      log: () => {},
      status: () => {
        polls++;
        seen.push(readMeasurement(state, "m-wait").state);
        return { current: null, machine: polls < 3 ? busy : calm };
      },
      runCommand: async () => ({ code: 0, answer: { ok: true } }),
    });
    expect(seen).toEqual(["queued", "waiting-for-quiet", "waiting-for-quiet"]);
    expect(readMeasurement(state, "m-wait").machine_at_start).toMatchObject({
      cpu: { background_cores: 1 },
      gpu: { busy_percent: 3 },
    });
  });

  it("status reads the machine once while a measurement runs", async () => {
    expect(measureStatus({ env, fake: true }).machine.cpu).toMatchObject({
      readings: 4,
    });
    await json("measure", "start", "suite", "--fake");
    const running = measureStatus({ env, fake: true });
    expect(running.state).toBe("busy");
    expect(running.machine.cpu).toMatchObject({ readings: 1 });
  });
});
