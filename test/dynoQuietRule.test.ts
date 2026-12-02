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
  preemptibleDaemon,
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
      // 0.0 + 0.3 + 50.0 percent above priority 4, in processes that
      // aren't preemptible system daemons;
      foregroundCores: 0.5,
      // 1.7 at priority 4, in mDNSResponder (not a preemptible daemon);
      backgroundCores: 0.02,
      // all of corespotlightd's threads, at any priority: 83.2 + 12.8
      // at priority 4, 10.0 + 4.0 above it. In neither bar.
      preemptibleCores: 1.1,
      preemptible: [{ pid: 39044, name: "corespotlightd", cores: 1.1 }],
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
    expect(cpuSplit({ os: "darwin", run })?.backgroundCores).toBe(0.02);
    expect(asked).toEqual(["ps -M -A"]);
  });
});

// mediaanalysisd at a full core at default priority (PRI 31, NI 0), as in
// the incident behind CS-1721, with a real foreground process beside it.
const daemonPs = (extra: string[] = []) =>
  [
    PS.split("\n")[0],
    "arobison          4612   ??  101.0 R    31T   0:00.10   0:00.15 /System/Library/PrivateFrameworks/MediaAnalysis.framework/Versions/A/mediaanalysisd",
    "                  4612        20.0 R    31T   0:02.93   1:02.62",
    "arobison          4700   ??    9.0 S    31T   0:00.10   0:00.15 /System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/Metadata.framework/Versions/A/Support/mdworker_shared",
    ...extra,
  ].join("\n");

describe("preemptible system work (CS-1721)", () => {
  it("names the daemons by program, and only in the system's folders", () => {
    const ok = (command: string | undefined) => preemptibleDaemon(command);
    expect(
      ok(
        "/System/Library/PrivateFrameworks/MediaAnalysis.framework/Versions/A/mediaanalysisd",
      ),
    ).toBe("mediaanalysisd");
    expect(ok("/usr/libexec/photoanalysisd")).toBe("photoanalysisd");
    expect(
      ok(
        "/System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/Metadata.framework/Versions/A/Support/mds_stores",
      ),
    ).toBe("mds_stores");
    expect(ok("/System/Library/CoreServices/mdworker_shared -s mdworker")).toBe(
      "mdworker_shared",
    );
    // A program of ours with a daemon's name, or a daemon's name inside another's, isn't one.
    expect(ok("/Users/me/build/mediaanalysisd")).toBeUndefined();
    expect(
      ok("/System/Library/PrivateFrameworks/X.framework/mediaanalysisd-helper"),
    ).toBeUndefined();
    expect(
      ok("/Applications/Safari.app/Contents/MacOS/Safari"),
    ).toBeUndefined();
    expect(ok("mediaanalysisd")).toBeUndefined();
    expect(ok(undefined)).toBeUndefined();
  });

  it("moves a daemon's CPU above background priority out of foreground, and names it", () => {
    const split = parseThreadPriorities(
      daemonPs([
        "me                 777 s001   50.0 R+   46T 123:45.67 10:00.00 node bench/dyno.mjs",
      ]),
    );
    expect(split).toMatchObject({
      // Only node's 50 percent is real foreground work.
      foregroundCores: 0.5,
      backgroundCores: 0,
      // 101.0 + 20.0 + 9.0.
      preemptibleCores: 1.3,
    });
    expect(split?.preemptible).toEqual([
      { pid: 4612, name: "mediaanalysisd", cores: 1.21 },
      { pid: 4700, name: "mdworker_shared", cores: 0.09 },
    ]);
  });

  it("counts a daemon's background-priority threads in neither bar (the owner, 2026-12-02), and other background work as before", () => {
    const split = parseThreadPriorities(
      [
        PS.split("\n")[0],
        "arobison          4612   ??    1.0 S    31T   0:00.10   0:00.15 /System/Library/PrivateFrameworks/MediaAnalysis.framework/Versions/A/mediaanalysisd",
        "                  4612        90.0 R     4T   0:02.93   1:02.62",
        "me                 888   ??   70.0 R     4T   0:02.93   1:02.62 /Users/me/indexer",
      ].join("\n"),
    );
    expect(split).toMatchObject({
      foregroundCores: 0,
      backgroundCores: 0.7,
      preemptibleCores: 0.91,
    });
  });

  it("leaves the machine quiet with mediaanalysisd at a full core and nothing else running", () => {
    const run = (file: string) =>
      file === "ps"
        ? [
            PS.split("\n")[0],
            "arobison          4612   ??  100.0 R    31T   0:00.10   0:00.15 /System/Library/PrivateFrameworks/MediaAnalysis.framework/Versions/A/mediaanalysisd",
            "root                 1   ??    0.5 S    31T   0:00.71   0:00.00 /sbin/launchd",
          ].join("\n")
        : machine()(file);
    const c = conditions(run);
    expect(c.quiet_enough).toBe(true);
    expect(c.reasons).toEqual([]);
    expect(c.cpu).toMatchObject({
      foreground_cores: 0.01,
      preemptible_cores: 1,
      preemptible_per_core: 0.13,
      preemptible_counted: false,
      preemptible_processes: [{ pid: 4612, name: "mediaanalysisd", cores: 1 }],
    });
  });

  it("without the exclusion that load would have held it: the same machine, named as foreground, is not quiet", () => {
    // The same full core, in a process that isn't a system daemon (a real
    // foreground process), still counts against the foreground bar.
    const run = (file: string) =>
      file === "ps"
        ? [
            PS.split("\n")[0],
            "arobison          4612   ??  250.0 R    31T   0:00.10   0:00.15 /Users/me/build/mediaanalysisd",
          ].join("\n")
        : machine()(file);
    const c = conditions(run);
    expect(c.quiet_enough).toBe(false);
    expect(c.reasons).toEqual([
      "foreground CPU 2.5 cores on 8 (0.31 per core, quiet below 0.2)",
    ]);
    expect(c.cpu.preemptible_cores).toBe(0);
  });

  it("still counts a real foreground process beside the daemon", () => {
    const run = (file: string) =>
      file === "ps"
        ? daemonPs([
            "me                 777 s001  200.0 R+   46T 123:45.67 10:00.00 node bench/dyno.mjs",
          ])
        : machine()(file);
    const c = conditions(run);
    expect(c.quiet_enough).toBe(false);
    expect(c.reasons).toEqual([
      "foreground CPU 2 cores on 8 (0.25 per core, quiet below 0.2)",
    ]);
    expect(c.cpu.preemptible_processes?.[0]).toMatchObject({
      name: "mediaanalysisd",
    });
  });

  it("averages the named processes over the readings", () => {
    let reading = 0;
    const figures = [2, 0, 0, 0];
    const run = (file: string) => {
      if (file === "ps") {
        return [
          PS.split("\n")[0],
          `arobison          4612   ??  ${((figures[reading] ?? 0) * 100).toFixed(1)} R    31T   0:00.10   0:00.15 /System/Library/PrivateFrameworks/MediaAnalysis.framework/Versions/A/mediaanalysisd`,
        ].join("\n");
      }
      if (file === "ioreg") {
        reading++;
      }
      return machine()(file);
    };
    const c = conditions(run);
    expect(c.cpu).toMatchObject({
      preemptible_cores: 0.5,
      preemptible_processes: [
        { pid: 4612, name: "mediaanalysisd", cores: 0.5 },
      ],
    });
  });

  it("names the three largest it excluded, and says nothing when there are none", () => {
    const daemon = (pid: number, name: string, percent: number) =>
      `arobison  ${pid}   ??  ${percent.toFixed(1)} R    31T   0:00.10   0:00.15 /usr/libexec/${name}`;
    const busy = conditions((file) =>
      file === "ps"
        ? [
            PS.split("\n")[0],
            daemon(1, "mds_stores", 30),
            daemon(2, "photoanalysisd", 80),
            daemon(3, "mdworker_shared", 20),
            daemon(4, "corespotlightd", 50),
          ].join("\n")
        : machine()(file),
    );
    expect(
      busy.cpu.preemptible_processes?.map((p: { name: string }) => p.name),
    ).toEqual(["photoanalysisd", "corespotlightd", "mds_stores"]);
    expect(conditions(machine()).cpu.preemptible_processes).toEqual([]);
  });

  it("says so in status's text and --json", async () => {
    const env = { ...process.env, DYNO_FAKE_PREEMPTIBLE: "1" };
    const lines: string[] = [];
    const code = await dispatch(["status", "--fake"], {
      table: TABLE,
      env,
      stdout: (line) => lines.push(line),
      stderr: () => {},
    });
    expect(code).toBe(EXIT.ok);
    expect(lines.join("\n")).toMatch(
      /excluded as preemptible .*: 1 cores \(0\.13 per core\), largest mediaanalysisd 1 \(pid 4612\)/,
    );
    expect(lines.join("\n")).toMatch(/machine: quiet enough to measure/);
    const out: string[] = [];
    await dispatch(["status", "--fake", "--json"], {
      table: TABLE,
      env,
      stdout: (line) => out.push(line),
      stderr: () => {},
    });
    expect(JSON.parse(out.join("\n")).machine.cpu).toMatchObject({
      preemptible_cores: 1,
      preemptible_counted: false,
      preemptible_processes: [{ name: "mediaanalysisd", cores: 1 }],
    });
  });

  it("reads nothing on Windows and says the CPU isn't split", () => {
    const asked: string[] = [];
    const c = conditions(
      (file) => {
        asked.push(file);
        return undefined;
      },
      { os: "win32" },
    );
    expect(c.cpu.read).toBeNull();
    expect(c.cpu.preemptible_cores).toBeUndefined();
    expect(asked).not.toContain("ps");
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
    ).toEqual({
      foreground: 0.1,
      background: 0.5,
      gpu: 15,
      load: 0.3,
    });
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

// Photos analysis and Spotlight indexing at chosen cores (CS-1724): the
// daemons CS-1721 leaves out never count, whatever they use (the owner,
// 2026-12-02: "No cap: Preemptible daemons never count, whatever they use.").
const program = (name: string) =>
  name === "mediaanalysisd"
    ? "/System/Library/PrivateFrameworks/MediaAnalysis.framework/Versions/A/mediaanalysisd"
    : `/System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/Metadata.framework/Versions/A/Support/${name}`;
const daemons =
  (list: { name: string; cores: number; pri?: number }[]) => (file: string) =>
    file === "ps"
      ? [
          PS.split("\n")[0],
          ...list.map(
            (d, i) =>
              `arobison  ${4600 + i}   ??  ${(d.cores * 100).toFixed(1)} R  ${String(d.pri ?? 31).padStart(4)}T   0:00.10   0:00.15 ${program(d.name)}`,
          ),
        ].join("\n")
      : machine({ foreground: 0.05 })(file);

describe("preemptible system work has no cap (CS-1724)", () => {
  it("never counts a daemon at several cores, at default priority", () => {
    const c = conditions(daemons([{ name: "mediaanalysisd", cores: 3.1 }]));
    expect(c.quiet_enough).toBe(true);
    expect(c.reasons).toEqual([]);
    expect(c.cpu).toMatchObject({
      foreground_cores: 0,
      background_cores: 0,
      preemptible_cores: 3.1,
      preemptible_counted: false,
      preemptible_processes: [
        { pid: 4600, name: "mediaanalysisd", cores: 3.1 },
      ],
    });
  });

  it("never counts Spotlight's re-index at background priority either, at about two cores", () => {
    // mdworker and mdworker_shared at about 2 cores, priority 4: the
    // post-reboot re-index that held measurements on 2026-12-02.
    const c = conditions(
      daemons([
        { name: "mdworker", cores: 1.2, pri: 4 },
        { name: "mdworker_shared", cores: 0.8, pri: 4 },
      ]),
    );
    expect(c.quiet_enough).toBe(true);
    expect(c.cpu).toMatchObject({
      foreground_cores: 0,
      background_cores: 0,
      preemptible_cores: 2,
      preemptible_counted: false,
    });
    expect(
      c.cpu.preemptible_processes?.map((p: { name: string }) => p.name),
    ).toEqual(["mdworker", "mdworker_shared"]);
  });

  it("still counts other background work and a real foreground process beside them", () => {
    const run = (file: string) =>
      file === "ps"
        ? [
            PS.split("\n")[0],
            `arobison  4600   ??  400.0 R    31T   0:00.10   0:00.15 ${program("mediaanalysisd")}`,
            "me                 888   ??  200.0 R     4T   0:02.93   1:02.62 /Users/me/indexer",
            "me                 777 s001  250.0 R+   46T 123:45.67 10:00.00 node bench/dyno.mjs",
          ].join("\n")
        : machine()(file);
    const c = conditions(run);
    expect(c.quiet_enough).toBe(false);
    expect(c.cpu).toMatchObject({
      foreground_cores: 2.5,
      background_cores: 2,
      preemptible_cores: 4,
    });
    expect(c.reasons).toEqual([
      "foreground CPU 2.5 cores on 8 (0.31 per core, quiet below 0.2)",
      "background CPU 2 cores on 8 (0.25 per core, quiet below 0.2)",
    ]);
  });

  it("has no setting for a cap: DYNO_QUIET_PREEMPTIBLE is ignored", () => {
    const run = daemons([{ name: "mediaanalysisd", cores: 5 }]);
    const c = conditions(run, { env: { DYNO_QUIET_PREEMPTIBLE: "0.5" } });
    expect(c.quiet_enough).toBe(true);
    expect(c.cpu.preemptible_counted).toBe(false);
    expect(Object.keys(quietBars({ DYNO_QUIET_PREEMPTIBLE: "0.5" }))).toEqual([
      "foreground",
      "background",
      "gpu",
      "load",
    ]);
  });

  it("names the largest it left out, and how much, in status's text and --json", async () => {
    const env = { ...process.env, DYNO_FAKE_PREEMPTIBLE: "3.1" };
    const lines: string[] = [];
    const code = await dispatch(["status", "--fake"], {
      table: TABLE,
      env,
      stdout: (line) => lines.push(line),
      stderr: () => {},
    });
    expect(code).toBe(EXIT.ok);
    expect(lines.join("\n")).toMatch(
      /excluded as preemptible .*: 3\.1 cores \(0\.39 per core\), largest mediaanalysisd 3\.1 \(pid 4612\)/,
    );
    expect(lines.join("\n")).toMatch(/machine: quiet enough to measure/);
    const out: string[] = [];
    await dispatch(["status", "--fake", "--json"], {
      table: TABLE,
      env,
      stdout: (line) => out.push(line),
      stderr: () => {},
    });
    expect(JSON.parse(out.join("\n")).machine.cpu).toMatchObject({
      preemptible_cores: 3.1,
      preemptible_counted: false,
      preemptible_processes: [{ name: "mediaanalysisd", cores: 3.1 }],
    });
  });
});
