// A run's device, configuration and state (CS-733): enrollment, the keys, the
// reuse match, the denylist and old runs reading under the device. Every test
// uses a temporary folder for the device's files and the results store, never
// the real ones, and a fixture environment: nothing measures.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, hostname, tmpdir, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { dispatch } from "../bench/suite/commands/dispatch.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import {
  DEVICE_ID,
  aliasProblem,
  configurationOf,
  deviceRecord,
  enrollDevice,
  hardwareKey,
  identityRecords,
  legacyIdentity,
  newDeviceId,
  readDevice,
  readHardware,
  readLegacyClaim,
  readStore,
  runAlias,
  runRecords,
  isTemporary,
  osSeries,
  ownNames,
  productName,
  scrub,
  shadowedAlias,
  stateOf,
} from "../bench/suite/devices.mjs";
import { makeRunId, runFields } from "../bench/suite/identity.mjs";
import { reuseKey, storedRuns } from "../bench/suite/reuse.mjs";
import { summarizeRun } from "../bench/suite/report.mjs";
import { conditions } from "../bench/suite/telemetry.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Made-up identifying details. None of them may reach a record.
const HOST = "DESKTOP-4F9K2QX";
const USER = "jdoe";
const SERIAL = "C02XYZ123ABC";
const GPU_UUID = "GPU-3f1c2a4e-0b7d-4c1e-9a55-1d2e3f4a5b6c";
const MAC = "a4:83:e7:12:9c:5d";
const IP = "192.168.1.42";
const names = [HOST, HOST.split(".")[0]!, USER];

/** What `system_profiler`, `nvidia-smi` and the others would say, serials and all. */
const hostile = (file: string, args: string[]): string | undefined => {
  if (file === "system_profiler") {
    return [
      "Graphics/Displays:",
      `    Apple M3 Pro of ${HOST}:`,
      `      Chipset Model: Apple M3 Pro ${HOST}`,
      `      Serial Number (system): ${SERIAL}`,
      `      Hardware UUID: ${GPU_UUID}`,
      `      Ethernet: ${MAC} ${IP}`,
    ].join("\n");
  }
  if (file === "pmset") {
    return "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1234567)\t42%; discharging";
  }
  return undefined;
};

/** An NVIDIA machine's `nvidia-smi`, with a UUID where a name belongs. */
const hostileNvidia = (file: string, args: string[]) =>
  file === "nvidia-smi" && args[0] === "--query-gpu=name"
    ? `NVIDIA GeForce RTX 4090 ${GPU_UUID}\n`
    : hostile(file, args);

const hardwareOf = (over: Json = {}) =>
  readHardware({
    platform: "darwin",
    cpuArch: "arm64",
    cpuList: [{ model: `Apple M3 Pro ${HOST}` }, { model: "x" }],
    memoryBytes: 36 * 2 ** 30,
    exec: hostile,
    names,
    ...over,
  });

/** An environment as a run records it (suite.mjs), on battery or AC. */
const environmentOf = (over: Json = {}): Json => ({
  os: "macOS 15.1 (darwin 24.1.0, arm64)",
  cpu: "Apple M3 Pro",
  cores: 12,
  memoryGiB: 36,
  browser: "chrome 142.0.7444.60",
  browserMode: "headless",
  browserArgs: ["--enable-unsafe-webgpu"],
  uncappedArgs: ["--disable-gpu-vsync"],
  viewport: "1400×900 CSS px, device scale 1; scenes 1280×720 CSS px",
  tools: { node: "v24.1.0", playwright: "1.50.0", vite: "7.0.0" },
  machineState: { power: "ac", battery: 100, loadAverage: [1.2, 1, 0.9] },
  idle: { gpuTemperatureMaxC: 41, cpuUtilityMean: 3.14159 },
  adapter: {
    vendor: "apple",
    architecture: "metal-3",
    description: "Apple M3 Pro",
  },
  ...over,
});

let dir: string;
let device: string;
let results: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dyno-devices-"));
  device = join(dir, "device");
  results = join(dir, "results");
  mkdirSync(results);
  env = {
    ...process.env,
    BENCH_DEVICE_DIR: device,
    BENCH_RESULTS: results,
    DYNO_STATE: join(dir, "state"),
    DYNO_FAKE: undefined,
    BENCH_MACHINE: undefined,
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const enroll = (alias = "laptop-a", over: Json = {}) =>
  enrollDevice({
    directory: device,
    alias,
    hardware: hardwareOf(),
    names,
    now: new Date("2026-11-24T10:00:00.000Z"),
    previousAlias: "mac-apple",
    ...over,
  });

describe("a device's ID", () => {
  it("is 128 random bits in base32, derived from nothing about the machine", () => {
    const a = newDeviceId();
    expect(a).toMatch(DEVICE_ID);
    expect(newDeviceId()).not.toBe(a);
    // Only the random bytes make it: the same bytes, the same ID.
    const fixed = () => Uint8Array.from({ length: 16 }, (_, i) => i * 7);
    expect(newDeviceId(fixed)).toBe(newDeviceId(fixed));
    expect(newDeviceId(() => new Uint8Array(16))).toBe("a".repeat(26));
    expect(newDeviceId(() => new Uint8Array(16).fill(255))).toBe(
      `${"7".repeat(25)}4`,
    );
  });
});

describe("dyno device enroll", () => {
  it("refuses the host name and the user name as an alias, in any case", () => {
    for (const alias of [
      HOST.toLowerCase(),
      "desktop-4f9k2qx",
      USER,
      HOST,
      USER.toUpperCase(),
    ]) {
      expect(aliasProblem(alias, names), alias).toMatch(
        /host name or your user name|lowercase letters/,
      );
      // The refusal doesn't repeat the name back.
      expect(aliasProblem(alias, names)?.toLowerCase()).not.toContain(
        USER.toLowerCase(),
      );
      expect(() => enroll(alias), alias).toThrow(/host name|lowercase/);
    }
    expect(existsSync(join(device, "device.json"))).toBe(false);
  });

  it("refuses an alias that holds the host name or the user name", () => {
    const own = ["Austin's MacBook Pro", "jdoe", "ab"];
    for (const alias of [
      "austins-macbook-pro",
      "austins-macbook-pro-2",
      "jdoe-laptop",
      "my-jdoe",
      "desk-ab",
      "ab",
    ]) {
      expect(aliasProblem(alias, own), alias).toMatch(/host name/);
    }
    // A short name only as a whole word; a vocabulary word only when equal.
    for (const alias of ["laptop-a", "abacus", "lab"]) {
      expect(aliasProblem(alias, own), alias).toBeUndefined();
    }
    expect(aliasProblem("mac-apple", ["mac.lan", "mac"])).toBeUndefined();
    expect(aliasProblem("mac", ["mac.lan", "mac"])).toMatch(/host name/);
  });

  it("refuses the short host name too, and a name that isn't an alias", () => {
    expect(() =>
      enroll("austins-mac", { names: ["austins-mac.local", "austins-mac"] }),
    ).toThrow(/host name/);
    for (const alias of ["Has Space", "x".repeat(33), "-lead", "", "UP-per-"]) {
      expect(() => enroll(alias), alias).toThrow();
    }
  });

  it("enrolls once: a random ID, the alias, the hardware, its key and class", () => {
    const { device: d } = enroll("laptop-a", { label: "The desk laptop" });
    expect(d).toMatchObject({
      alias: "laptop-a",
      label: "The desk laptop",
      class: "apple-m3-laptop",
      enrolled: "2026-11-24T10:00:00.000Z",
    });
    expect(d.id).toMatch(DEVICE_ID);
    expect(d.hardwareKey).toBe(hardwareKey(d.hardware));
    expect(readDevice(device)).toEqual(d);
    expect(statSync(join(device, "device.json")).mode & 0o077).toBe(0);
  });

  it("is fixed afterward: a second enrollment is refused and changes nothing", () => {
    const first = enroll("laptop-a");
    const bytes = readFileSync(join(device, "device.json"), "utf8");
    expect(() => enroll("laptop-b")).toThrow(/already enrolled as "laptop-a"/);
    expect(readFileSync(join(device, "device.json"), "utf8")).toBe(bytes);
    expect(readDevice(device)?.id).toBe(first.device.id);
  });

  it("refuses a device file it can't read, rather than become another device", () => {
    mkdirSync(device);
    writeFileSync(join(device, "device.json"), "{ not json");
    expect(() => readDevice(device)).toThrow(/isn't readable/);
    writeFileSync(join(device, "device.json"), JSON.stringify({ alias: "x" }));
    expect(() => readDevice(device)).toThrow(/doesn't hold a device/);
  });

  it("keeps the same class for hardware that differs only in memory", () => {
    const a = hardwareOf();
    const b = hardwareOf({ memoryBytes: 64 * 2 ** 30 });
    expect(hardwareKey(a)).not.toBe(hardwareKey(b));
    expect(deviceRecord({ alias: "a", hardware: a }).class).toBe(
      deviceRecord({ alias: "a", hardware: b }).class,
    );
  });
});

describe("hardware and the denylist", () => {
  it("is read field by field and scrubbed: no host, user, serial, UUID, MAC or IP", () => {
    const hardware = hardwareOf();
    expect(hardware).toMatchObject({
      platform: "mac-arm64",
      cores: 2,
      memoryGiB: 36,
      form: "laptop",
      source: "os",
    });
    expect(hardware.gpus[0]).toMatchObject({
      vendor: "apple",
      architecture: "m3",
    });
    const nvidia = hardwareOf({ exec: hostileNvidia });
    expect(nvidia.gpus[0]).toEqual({
      vendor: "nvidia",
      architecture: "lovelace",
      description: "NVIDIA GeForce RTX 4090",
    });
    expect(JSON.stringify(nvidia)).not.toContain(GPU_UUID);
    expect(JSON.stringify(hardware)).not.toMatch(
      new RegExp(`${HOST}|${USER}|${SERIAL}|${GPU_UUID}|${MAC}|${IP}`, "i"),
    );
    expect(scrub(`x ${GPU_UUID} ${MAC} ${IP} ${HOST} y`, names)).toBe("x y");
    // A browser's own version number isn't an address.
    expect(scrub("Chrome 142.0.7444.60")).toBe("Chrome 142.0.7444.60");
    // Compressed IPv6, a bare MAC and a dotted one.
    expect(scrub("a fe80::1c2b:3d4e%en0 b 2001:db8::1 c")).toBe("a b c");
    expect(scrub("a a483e7129c5d b a483.e712.9c5d c")).toBe("a b c");
    // Names of any length: short ones as whole words only.
    expect(scrub("Al's plan, by al, for Alpha", ["al"])).toBe(
      "'s plan, by , for Alpha",
    );
    // A host named after a vocabulary word says nothing, and stays.
    expect(scrub("mac-arm64", ["mac"])).toBe("mac-arm64");
  });

  it("finds none in any identity field of a run's records, from this machine's own names", () => {
    // This machine's real names (host whole, short and with .local, user,
    // home folder), and made-up ones, in every field a machine can fill.
    const host = hostname();
    const short = host.split(".")[0]!;
    const real = [
      host,
      short,
      `${short}.local`,
      `${short}.example.org`,
      userInfo().username,
      basename(homedir()),
    ];
    const vocabulary =
      /^(mac|win|linux|other|nvidia|amd|apple|intel|laptop|desktop|unknown)$/i;
    // A name that is a word of the fixed vocabulary (a host called "mac")
    // says nothing, and the records use those words themselves.
    const secrets = [...real, HOST, USER].filter(
      (n) => n.length > 0 && !vocabulary.test(n.split(".")[0]!),
    );
    // A serial number has no shape to scrub by: it is kept out by reading
    // only named fields (the system_profiler fixture holds one, unread).
    const spice = (text: string) =>
      `${text} ${secrets.join(" ")} ${GPU_UUID} ${MAC} ${IP} fe80::1%en0`;
    const own = [...ownNames(), ...names];
    const hostileEnvironment = environmentOf({
      os: spice(
        "Darwin Kernel Version 25.1.0: Tue Oct 14 20:12:00 PDT 2025 (darwin 25.1.0, arm64)",
      ),
      browser: spice("chrome 142.0.7444.60"),
      browserArgs: [spice("--enable-unsafe-webgpu")],
      uncappedArgs: [spice("--disable-gpu-vsync")],
      viewport: spice("1400×900 CSS px"),
      gpuDriver: spice("566.36"),
      powerPlan: spice(`${USER}'s plan`),
      tools: { node: spice("v24.1.0") },
      machineState: {
        power: "ac",
        thermal: spice("nominal"),
        memoryPressure: spice("normal"),
      },
    });
    const { device: d } = enroll("laptop-a", {
      label: spice("The desk laptop"),
      names: own,
      hardware: hardwareOf({
        names: own,
        cpuList: [{ model: spice("Apple M3 Pro") }],
      }),
    });
    const identity = {
      kind: "bench" as const,
      purpose: "dev" as const,
      worktree: "main checkout",
      base: { ref: "main" },
      machine: d.alias,
      servedFrom: d.alias,
    };
    // What suite.mjs and coldstart spread into the run's results: the three
    // records and the scrubbed `environment` that replaces the raw one.
    const records = identityRecords({
      environment: hostileEnvironment,
      identity: { ...identity, servedFrom: spice("laptop-a") },
      prepared: {
        enrolled: d,
        hardware: hardwareOf({
          names: own,
          cpuList: [{ model: spice("Apple M3 Pro") }],
        }),
      },
      names: own,
    });
    const fields = {
      ...runFields(identity as never, new Date("2026-11-24T10:00:00Z")),
      ...records,
    };
    // Every field got a hostile value: the test can fail on each, and on the
    // run's own `environment` (the raw power plan, the OS string and more).
    expect(records.environment).toMatchObject({
      browserMode: "headless",
      powerPlan: expect.stringContaining("plan"),
    });
    expect(JSON.stringify(hostileEnvironment).toLowerCase()).toContain(
      USER.toLowerCase(),
    );
    expect(Object.keys(records.configuration)).toEqual(
      expect.arrayContaining([
        "os",
        "browser",
        "browserArgs",
        "uncappedArgs",
        "viewport",
        "gpuDriver",
        "powerPlan",
        "servedFrom",
        "tools",
      ]),
    );
    const text = JSON.stringify([
      fields,
      readFileSync(join(device, "device.json"), "utf8"),
      readFileSync(join(device, "legacy.json"), "utf8"),
    ]).toLowerCase();
    for (const secret of [...secrets, SERIAL, GPU_UUID, MAC, IP]) {
      expect(text, secret).not.toContain(secret.toLowerCase());
    }
    expect(text).not.toMatch(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
    );
    expect(text).not.toMatch(/\b[0-9a-f]{2}(?::[0-9a-f]{2}){5}\b/i);
    expect(text).not.toMatch(/fe80::/);
    expect(text).not.toMatch(
      /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/,
    );
  });

  it("knows the user and host names the environment gives", () => {
    const own = ownNames({
      host: "Desk-7.local",
      user: "os-user",
      env: {
        USER: "env-user",
        USERNAME: "win-user",
        LOGNAME: "log-user",
        COMPUTERNAME: "DESK-7-PC",
        HOME: "/Users/home-user",
      },
    });
    expect(own).toEqual(
      expect.arrayContaining([
        "Desk-7.local",
        "Desk-7",
        "os-user",
        "env-user",
        "win-user",
        "log-user",
        "DESK-7-PC",
        "home-user",
      ]),
    );
  });
});

describe("the configuration", () => {
  it("keys every field but the tools, and its series key leaves out version numbers", () => {
    const a = configurationOf(environmentOf());
    expect(a.tools).toEqual({
      node: "v24.1.0",
      playwright: "1.50.0",
      vite: "7.0.0",
    });
    const tools = configurationOf(
      environmentOf({ tools: { node: "v25.0.0" } }),
    );
    expect(tools.configKey).toBe(a.configKey);
    expect(tools.seriesKey).toBe(a.seriesKey);
    // A browser update is a new configuration, in the same series.
    const update = configurationOf(
      environmentOf({ browser: "chrome 143.0.7499.10" }),
    );
    expect(update.configKey).not.toBe(a.configKey);
    expect(update.seriesKey).toBe(a.seriesKey);
    // A flag is a new series.
    const flag = configurationOf(
      environmentOf({ browserArgs: ["--enable-unsafe-webgpu", "--x"] }),
    );
    expect(flag.configKey).not.toBe(a.configKey);
    expect(flag.seriesKey).not.toBe(a.seriesKey);
    // So is where the pages came from (CS-407).
    const remote = configurationOf(environmentOf(), { servedFrom: "win" });
    expect(remote.configKey).not.toBe(a.configKey);
  });

  it("follows a series by the OS's family and major version, and the browser's and driver's names", () => {
    // Real strings, in the form the suite records them.
    const build = (date: string, release: string) =>
      `Darwin Kernel Version ${release}: ${date}; root:xnu-12377.41.6~2/RELEASE_ARM64_T6041 (darwin ${release}, arm64)`;
    const darwinA = build("Tue Oct 14 20:12:00 PDT 2025", "25.1.0");
    const darwinB = build("Wed Nov 19 21:30:11 PST 2025", "25.2.0");
    const darwinNext = build("Mon Sep 14 10:00:00 PDT 2026", "26.0.0");
    const win11 = "Windows 11 Pro (win32 10.0.26100, x64)";
    const win11b = "Windows 11 Pro (win32 10.0.26200, x64)";
    const win10 = "Windows 10 Pro (win32 10.0.19045, x64)";
    const linux =
      "#1 SMP PREEMPT_DYNAMIC Debian 6.1.115-1 (2024-11-01) (linux 6.1.0-27-amd64, x64)";
    expect(osSeries(darwinA)).toBe("darwin 25 arm64");
    expect(osSeries(win11)).toBe("windows 11 x64");
    expect(osSeries(win10)).toBe("windows 10 x64");
    expect(osSeries(linux)).toBe("linux 6 x64");
    expect(productName("chrome 142.0.7444.60")).toBe("chrome");
    expect(productName("Microsoft Edge 142.0.3595.53")).toBe("microsoft edge");
    expect(productName("566.36")).toBe("present");
    const series = (over: Json) =>
      configurationOf(environmentOf(over), { names }).seriesKey;
    // Two kernel builds (dates and all) and a browser update: one series.
    expect(series({ os: darwinA })).toBe(series({ os: darwinB }));
    expect(series({ os: darwinA, browser: "chrome 142.0.1" })).toBe(
      series({ os: darwinA, browser: "chrome 143.0.2" }),
    );
    expect(series({ os: win11, gpuDriver: "566.36" })).toBe(
      series({ os: win11b, gpuDriver: "572.16" }),
    );
    // A major OS release, another browser: a new series.
    expect(series({ os: darwinA })).not.toBe(series({ os: darwinNext }));
    expect(series({ os: win11 })).not.toBe(series({ os: win10 }));
    expect(series({ browser: "chrome 142.0.1" })).not.toBe(
      series({ browser: "msedge 142.0.1" }),
    );
  });
});

describe("a switch of power source", () => {
  const ac = environmentOf();
  const battery = environmentOf({
    machineState: { power: "battery", battery: 61, loadAverage: [2, 1, 1] },
  });
  const records = (environment: Json) => {
    const { device: d } = readDevice(device)
      ? { device: readDevice(device)! }
      : enroll();
    return runRecords({
      environment,
      enrolled: d,
      alias: d.alias,
      hardware: hardwareOf(),
      servedFrom: d.alias,
    });
  };

  it("changes only the state: the device, configKey and seriesKey stay", () => {
    const a = records(ac);
    const b = records(battery);
    expect(b.device).toEqual(a.device);
    expect(b.configuration).toEqual(a.configuration);
    expect(b.state).not.toEqual(a.state);
    expect(a.state.before).toMatchObject({ power: "ac", battery: 100 });
    expect(b.state.before).toMatchObject({ power: "battery", battery: 61 });
    expect(reuseKey(b)).toBe(reuseKey(a));
  });

  it("reads old environments the same way (Windows' own power field)", () => {
    const old = { ...ac, machineState: undefined, power: "AC (no battery)" };
    expect(stateOf(old).before.power).toBe("ac");
    expect(stateOf({ ...old, power: "battery" }).before.power).toBe("battery");
    expect(stateOf({ ...old, power: undefined }).before.power).toBeUndefined();
  });

  it("matches stored runs on reuseKey and the same power source", () => {
    const a = records(ac);
    const put = (name: string, environment: Json, key: string) =>
      writeFileSync(
        join(results, `${name}.json`),
        JSON.stringify({
          environment,
          reuse: { reuseKey: key, method: "m" },
          configs: [{ id: "2.0", engineKey: "e" }],
          runs: [
            {
              config: "2.0",
              sceneKey: "s",
              metrics: { status: "ok" },
              validity: { verdict: "valid" },
            },
          ],
        }),
      );
    const now = Date.now();
    const stamp = (ms: number) =>
      new Date(now - ms).toISOString().replace(/[:.]/g, "-");
    put(`${stamp(1000)}-laptop-a`, ac, reuseKey(a));
    put(`${stamp(2000)}-laptop-a`, battery, reuseKey(a));
    put(`${stamp(3000)}-laptop-a`, ac, "another-device-or-config");
    // Stored before CS-733: a machine key, no reuse key. It doesn't match.
    writeFileSync(
      join(results, `${stamp(4000)}.json`),
      JSON.stringify({ environment: ac, reuse: { machine: "m", method: "m" } }),
    );
    const query = { reuseKey: reuseKey(a), method: "m", days: 3650 };
    expect(storedRuns(results, { ...query, power: "ac" })).toHaveLength(1);
    expect(storedRuns(results, { ...query, power: "battery" })).toHaveLength(1);
    expect(storedRuns(results, { ...query, power: undefined })).toHaveLength(0);
  });

  it("stops reuse when the hardware changes: same device, same configuration, another hardwareKey", () => {
    const { device: d } = enroll();
    const make = (hardware: ReturnType<typeof hardwareOf>) =>
      runRecords({
        environment: ac,
        enrolled: d,
        alias: d.alias,
        hardware,
        servedFrom: d.alias,
      });
    const before = make(hardwareOf());
    const upgraded = make(hardwareOf({ memoryBytes: 64 * 2 ** 30 }));
    expect(upgraded.device.id).toBe(before.device.id);
    expect(upgraded.configuration.configKey).toBe(
      before.configuration.configKey,
    );
    expect(upgraded.device.hardwareKey).not.toBe(before.device.hardwareKey);
    expect(reuseKey(upgraded)).not.toBe(reuseKey(before));
    // A stored run of the old hardware isn't found by the new key.
    writeFileSync(
      join(
        results,
        `${new Date().toISOString().replace(/[:.]/g, "-")}-laptop-a.json`,
      ),
      JSON.stringify({
        environment: ac,
        reuse: { reuseKey: reuseKey(before), method: "m" },
        configs: [{ id: "2.0", engineKey: "e" }],
        runs: [
          {
            config: "2.0",
            sceneKey: "s",
            metrics: { status: "ok" },
            validity: { verdict: "valid" },
          },
        ],
      }),
    );
    const find = (key: string) =>
      storedRuns(results, { reuseKey: key, power: "ac", method: "m", days: 1 });
    expect(find(reuseKey(before))).toHaveLength(1);
    expect(find(reuseKey(upgraded))).toHaveLength(0);
  });

  it("keys an unenrolled machine on its hardware, so reuse still works", () => {
    const hardware = hardwareOf();
    const unenrolled = runRecords({
      environment: ac,
      alias: "mac-apple",
      hardware,
    });
    expect(unenrolled.device).toMatchObject({ enrolled: false });
    expect(unenrolled.device.id).toBeUndefined();
    expect(reuseKey(unenrolled)).toBe(reuseKey(unenrolled));
    const other = runRecords({
      environment: ac,
      alias: "mac-apple",
      hardware: hardwareOf({ memoryBytes: 8 * 2 ** 30 }),
    });
    expect(reuseKey(other)).not.toBe(reuseKey(unenrolled));
    // A new configuration is a new key, and so is another device.
    const flagged = runRecords({
      environment: environmentOf({ browserArgs: ["--x"] }),
      alias: "mac-apple",
      hardware,
    });
    expect(reuseKey(flagged)).not.toBe(reuseKey(unenrolled));
    const { device: d } = enroll();
    const enrolled = (alias: string, id: string) =>
      runRecords({
        environment: ac,
        enrolled: { ...d, id, alias },
        alias,
        hardware,
      });
    expect(reuseKey(enrolled("laptop-a", d.id))).not.toBe(
      reuseKey(enrolled("laptop-b", "b".repeat(26))),
    );
  });
});

describe("the power plan and the run's environment", () => {
  it("is scrubbed where conditions() reads it, for every writer", () => {
    const run = (file: string) =>
      file === "powercfg"
        ? `Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (${USER}'s plan)`
        : file === "powershell"
          ? "2"
          : undefined;
    const out = conditions({ run, os: "win32", names }) as Json;
    expect(out.powerPlan).toBe("'s plan");
    expect(JSON.stringify(out)).not.toContain(USER);
    // Without the source scrub the plan keeps the name.
    expect(conditions({ run, os: "win32", names: [] }).powerPlan).toBe(
      `${USER}'s plan`,
    );
  });

  it("a run written by workApiRun carries no host or user name in its environment", () => {
    // The OS family's name stands in for a name of this machine: the run's
    // environment names it (`os`), and COMPUTERNAME says it is the host's.
    const family = process.platform;
    const out = join(dir, "work-api-results");
    const r = spawnSync(
      process.execPath,
      [
        fileURLToPath(
          new URL("../bench/suite/workApiRun.mjs", import.meta.url),
        ),
        "--configs",
        "none",
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          BENCH_RESULTS: out,
          COMPUTERNAME: family,
        },
      },
    );
    expect(r.status, r.stderr).toBe(0);
    const file = readdirSync(out).find(
      (n) => n.endsWith(".json") && !n.endsWith(".summary.json"),
    )!;
    const written = JSON.parse(readFileSync(join(out, file), "utf8"));
    expect(written.environment.os).toBeTypeOf("string");
    expect(JSON.stringify(written.environment).toLowerCase()).not.toContain(
      family,
    );
  });
});

describe("the alias a run uses", () => {
  it("is the enrolled device's, else BENCH_MACHINE, else the default", () => {
    const given = { ...env, BENCH_MACHINE: "bench-alias" };
    expect(runAlias({ env: given, directory: device })).toBe("bench-alias");
    expect(shadowedAlias({ env: given })).toBeUndefined();
    enroll("laptop-a");
    expect(runAlias({ env: given, directory: device })).toBe("laptop-a");
    expect(runAlias({ env, directory: device })).toBe("laptop-a");
    // A BENCH_MACHINE that the enrollment overrides is reported, not obeyed.
    expect(shadowedAlias({ env: given })).toBe("bench-alias");
    expect(
      shadowedAlias({ env: { ...given, BENCH_MACHINE: "laptop-a" } }),
    ).toBeUndefined();
  });
});

describe("a change of hardware", () => {
  it("is recorded in the run, not absorbed", () => {
    const { device: d } = enroll();
    const same = deviceRecord({
      enrolled: d,
      alias: d.alias,
      hardware: d.hardware,
    });
    expect(same.hardwareChanged).toBeUndefined();
    const upgraded = deviceRecord({
      enrolled: d,
      alias: d.alias,
      hardware: hardwareOf({ memoryBytes: 64 * 2 ** 30 }),
    });
    expect(upgraded.id).toBe(d.id);
    expect(upgraded.hardwareChanged).toEqual({
      enrolledKey: d.hardwareKey,
      fields: ["memoryGiB"],
    });
  });
});

describe("an existing store", () => {
  const legacyRun = (over: Json = {}) => ({
    date: "2026-11-10T09:00:00.000Z",
    environment: environmentOf(),
    runs: [],
    ...over,
  });
  const files = () =>
    Object.fromEntries(
      readdirSync(results).map((name) => [
        name,
        {
          bytes: readFileSync(join(results, name), "utf8"),
          mtime: statSync(join(results, name)).mtimeMs,
        },
      ]),
    );

  beforeEach(() => {
    const put = (name: string, body: Json) =>
      writeFileSync(join(results, `${name}.json`), JSON.stringify(body));
    put("2026-11-10T09-00-00-000Z", legacyRun());
    put(
      "2026-11-11T09-00-00-000Z-mac-apple",
      legacyRun({ machine: "mac-apple" }),
    );
    // Another machine's runs: other CPU, other memory.
    put(
      "2026-11-12T09-00-00-000Z-win-nvidia",
      legacyRun({
        machine: "win-nvidia",
        environment: environmentOf({ cpu: "Other CPU", memoryGiB: 64 }),
      }),
    );
    put(
      "2026-11-13T09-00-00-000Z",
      legacyRun({ environment: environmentOf({ memoryGiB: 8 }) }),
    );
  });

  it("loads unchanged: it summarizes, and reads as baseline runs", () => {
    for (const name of readdirSync(results)) {
      const s = summarizeRun(
        JSON.parse(readFileSync(join(results, name), "utf8")),
      ) as Json;
      expect(s.purpose).toBe("baseline");
      expect(s.device).toBeUndefined();
    }
  });

  it("reads under the device after enrollment, with no file changed", () => {
    const before = files();
    const { device: d, claim } = enroll("laptop-a", {
      hardware: hardwareOf({
        cpuList: Array.from({ length: 12 }, () => ({ model: "Apple M3 Pro" })),
      }),
    });
    expect(readLegacyClaim(device)).toEqual(claim);
    expect(claim).toMatchObject({
      device: d.id,
      match: { cpu: "Apple M3 Pro", cores: 12, memoryGiB: 36 },
    });
    const rows = readStore(results, claim, d);
    const owners = Object.fromEntries(
      rows.map((r) => [r.id, r.device?.id === d.id]),
    );
    expect(owners).toEqual({
      "2026-11-10T09-00-00-000Z": true,
      "2026-11-11T09-00-00-000Z-mac-apple": true,
      "2026-11-12T09-00-00-000Z-win-nvidia": false,
      "2026-11-13T09-00-00-000Z": false,
    });
    expect(rows.every((r) => r.legacy)).toBe(true);
    // Not one result file changed: bytes and modification times.
    expect(files()).toEqual(before);
    // The old run's configuration and state derive from its environment.
    const old = JSON.parse(
      readFileSync(join(results, "2026-11-10T09-00-00-000Z.json"), "utf8"),
    );
    const read = legacyIdentity(old, claim, d);
    expect(read.device).toMatchObject({ id: d.id, alias: "laptop-a" });
    expect(read.configuration.configKey).toBe(
      configurationOf(environmentOf()).configKey,
    );
    expect(read.state.before.power).toBe("ac");
  });

  it("tells two machines of one model apart by the alias their runs carry", () => {
    const put = (name: string, body: Json) =>
      writeFileSync(join(results, `${name}.json`), JSON.stringify(body));
    // A second machine with the same hardware, named desk-b; its runs are
    // in the same store (a copied or shared results folder).
    put("2026-11-14T09-00-00-000Z-desk-b", legacyRun({ machine: "desk-b" }));
    put("2026-11-15T09-00-00-000Z-desk-b", legacyRun());
    // From before aliases, with no GPU text: can't tell, so not claimed.
    put(
      "2026-11-16T09-00-00-000Z",
      legacyRun({ environment: environmentOf({ adapter: undefined }) }),
    );
    const twelve = hardwareOf({
      cpuList: Array.from({ length: 12 }, () => ({ model: "Apple M3 Pro" })),
    });
    const { device: d, claim } = enroll("laptop-a", {
      hardware: twelve,
      previousAlias: "mac-apple",
    });
    expect(claim?.match.alias).toBe("mac-apple");
    const owners = Object.fromEntries(
      readStore(results, claim, d).map((r) => [r.id, r.device?.id === d.id]),
    );
    expect(owners).toMatchObject({
      "2026-11-11T09-00-00-000Z-mac-apple": true,
      "2026-11-10T09-00-00-000Z": true,
      "2026-11-14T09-00-00-000Z-desk-b": false,
      "2026-11-15T09-00-00-000Z-desk-b": false,
      "2026-11-16T09-00-00-000Z": false,
    });
  });

  it("doesn't write a previous alias that holds the host or user name into the claim", () => {
    const put = (name: string, body: Json) =>
      writeFileSync(join(results, `${name}.json`), JSON.stringify(body));
    put(
      "2026-11-17T09-00-00-000Z-austins-macbook-pro",
      legacyRun({ machine: "austins-macbook-pro" }),
    );
    const twelve = hardwareOf({
      cpuList: Array.from({ length: 12 }, () => ({ model: "Apple M3 Pro" })),
    });
    const {
      device: d,
      claim,
      aliasDropped,
    } = enroll("laptop-a", {
      hardware: twelve,
      names: ["Austin's MacBook Pro"],
      previousAlias: "austins-macbook-pro",
    });
    expect(aliasDropped).toBe(true);
    expect(claim?.match).not.toHaveProperty("alias");
    expect(readFileSync(join(device, "legacy.json"), "utf8")).not.toContain(
      "austins",
    );
    const owners = Object.fromEntries(
      readStore(results, claim, d).map((r) => [r.id, r.device?.id === d.id]),
    );
    // Runs that carry that alias aren't claimed; the others are, as before.
    expect(owners["2026-11-17T09-00-00-000Z-austins-macbook-pro"]).toBe(false);
    expect(owners["2026-11-10T09-00-00-000Z"]).toBe(true);
    expect(
      enroll("laptop-c", {
        directory: join(dir, "another-device"),
        previousAlias: "mac-apple",
      }).aliasDropped,
    ).toBe(false);
  });

  it("never replaces a claim: after a re-enrollment the runs stay with the first device", () => {
    const twelve = hardwareOf({
      cpuList: Array.from({ length: 12 }, () => ({ model: "Apple M3 Pro" })),
    });
    const first = enroll("laptop-a", { hardware: twelve });
    const claimBytes = readFileSync(join(device, "legacy.json"), "utf8");
    // The owner moves device.json aside and enrolls again.
    writeFileSync(
      join(device, "device.old.json"),
      readFileSync(join(device, "device.json")),
    );
    rmSync(join(device, "device.json"));
    const second = enroll("laptop-b", { hardware: twelve });
    expect(second.claimKept).toBe(true);
    expect(readFileSync(join(device, "legacy.json"), "utf8")).toBe(claimBytes);
    expect(second.claim?.device).toBe(first.device.id);
    const claimed = readStore(results, readLegacyClaim(device), second.device)
      .filter((r) => r.device)
      .map((r) => r.id);
    expect(claimed).toEqual([]);
  });

  it("claims nothing before enrollment", () => {
    const rows = readStore(results, undefined, undefined);
    expect(rows.every((r) => r.device === undefined)).toBe(true);
  });

  it("names a run's id with the enrolled alias", () => {
    enroll("laptop-a");
    expect(
      makeRunId(
        new Date("2026-11-24T10:00:00.000Z"),
        readDevice(device)!.alias,
      ),
    ).toBe("2026-11-24T10-00-00-000Z-laptop-a");
  });
});

describe("dyno device", () => {
  async function dyno(...argv: string[]) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await dispatch(argv, {
      table: TABLE,
      env,
      stdout: (line: string) => out.push(line),
      stderr: (line: string) => err.push(line),
    });
    return { code, out: out.join("\n"), err: err.join("\n") };
  }
  const json = async (...argv: string[]) => {
    const { code, out } = await dyno(...argv, "--json");
    return { code, body: JSON.parse(out) as Json };
  };

  it("shows a machine that isn't enrolled, and how to enroll it", async () => {
    const { code, body } = await json("device", "show", "--fake");
    expect(code).toBe(0);
    expect(body).toMatchObject({ enrolled: false });
    expect(body.hardwareKey).toMatch(/^[0-9a-f]{16}$/);
    const text = await dyno("device", "show", "--fake");
    expect(text.out).toContain("dyno device enroll --alias <name>");
  });

  it("enrolls, then shows and lists the device", async () => {
    writeFileSync(
      join(results, "2026-11-10T09-00-00-000Z.json"),
      JSON.stringify({
        environment: environmentOf({
          cpu: "Example 10-core CPU",
          cores: 10,
          memoryGiB: 32,
          adapter: { description: "Example GPU 16-core" },
        }),
        runs: [],
      }),
    );
    const enrolled = await json(
      "device",
      "enroll",
      "--alias",
      "laptop-a",
      "--fake",
    );
    expect(enrolled.code).toBe(0);
    expect(enrolled.body).toMatchObject({
      enrolled: true,
      device: { alias: "laptop-a", class: "examplevendor-gen-3-laptop" },
      legacyRuns: 1,
    });
    expect(enrolled.body.device.id).toMatch(DEVICE_ID);

    const shown = await json("device", "show", "--fake");
    expect(shown.body).toMatchObject({
      enrolled: true,
      hardwareChanged: [],
      legacyRuns: 1,
    });
    expect(shown.body.device.id).toBe(enrolled.body.device.id);

    const listed = await json("device", "list");
    expect(listed.body.devices).toEqual([
      expect.objectContaining({
        alias: "laptop-a",
        here: true,
        enrolled: true,
        runs: 1,
        claimedLegacy: 1,
      }),
    ]);
    const table = await dyno("device", "list");
    expect(table.out).toContain("laptop-a");
    expect(table.out).toContain("* this machine");
  });

  it("refuses the host name and the user name, and a second enrollment", async () => {
    const bare = await dyno("device", "enroll");
    expect(bare.code).toBe(2);
    expect(bare.err).toMatch(/--alias/);
    const { hostname, userInfo } = await import("node:os");
    for (const name of [hostname().split(".")[0]!, userInfo().username]) {
      const r = await dyno(
        "device",
        "enroll",
        "--alias",
        name.toLowerCase(),
        "--fake",
      );
      expect(r.code, name).toBe(2);
      expect(existsSync(join(device, "device.json"))).toBe(false);
    }
    expect(
      (await dyno("device", "enroll", "--alias", "laptop-a", "--fake")).code,
    ).toBe(0);
    const again = await dyno(
      "device",
      "enroll",
      "--alias",
      "laptop-b",
      "--fake",
    );
    expect(again.code).toBe(2);
    expect(again.err).toMatch(/already enrolled as "laptop-a"/);
  });

  it("--fake never enrolls a machine outside a temporary folder", async () => {
    // A home folder that isn't temporary (and doesn't exist): --fake must
    // write nothing there, nor anywhere else.
    const away = "/nonexistent-dyno-test-home";
    env = { ...env, HOME: away, BENCH_DEVICE_DIR: undefined };
    expect(isTemporary(join(away, ".cesium-bench"))).toBe(false);
    expect(isTemporary(join(device, "x"))).toBe(true);
    const r = await json("device", "enroll", "--alias", "laptop-a", "--fake");
    expect(r.code).toBe(0);
    expect(r.body).toMatchObject({ enrolled: false, fake: true });
    expect(existsSync(away)).toBe(false);
    const text = await dyno(
      "device",
      "enroll",
      "--alias",
      "laptop-a",
      "--fake",
    );
    expect(text.out).toContain("nothing written");
    // A second --fake run is not refused: nothing was enrolled.
    expect(existsSync(join(device, "device.json"))).toBe(false);
  });

  it("prints no path with the home folder's name, in text or JSON", async () => {
    const name = "hostile-person-name";
    const home = join(dir, name);
    mkdirSync(home);
    env = {
      ...env,
      HOME: home,
      BENCH_DEVICE_DIR: undefined,
    };
    const seen: string[] = [];
    const run = async (...argv: string[]) => {
      const text = await dyno(...argv);
      const asJson = await dyno(...argv, "--json");
      seen.push(text.out, text.err, asJson.out, asJson.err);
      return { text, asJson };
    };
    await run("device", "show", "--fake");
    const enrolled = await run(
      "device",
      "enroll",
      "--alias",
      "laptop-a",
      "--fake",
    );
    expect(enrolled.text.out).toContain("~/.cesium-bench/device.json");
    expect(enrolled.text.out).toContain("nothing written");
    // --fake wrote nothing, so enroll for real, as `dyno device enroll` does
    // (a test's device folder under HOME), to reach the later messages.
    enrollDevice({
      directory: join(home, ".cesium-bench"),
      alias: "laptop-a",
      hardware: hardwareOf(),
      names,
      previousAlias: "mac-apple",
    });
    const again = await run(
      "device",
      "enroll",
      "--alias",
      "laptop-b",
      "--fake",
    );
    expect(again.text.err).toContain("~/.cesium-bench/device.json");
    await run("device", "list");
    // An unreadable device file.
    writeFileSync(join(home, ".cesium-bench", "device.json"), "{ not json");
    const broken = await run("device", "show", "--fake");
    expect(broken.text.err).toContain("~/.cesium-bench/device.json");
    writeFileSync(join(home, ".cesium-bench", "device.json"), "{}");
    await run("device", "list");
    expect(seen.join("\n")).not.toContain(name);
    expect(seen.join("\n")).not.toContain(dir);
  });

  it("--fake refuses the default folder, and a TMPDIR that is the home folder or above it", async () => {
    const home = join(dir, "home");
    mkdirSync(home);
    const saved = process.env.TMPDIR;
    try {
      for (const tmp of [home, dir]) {
        process.env.TMPDIR = tmp;
        const own = { ...env, HOME: home, BENCH_DEVICE_DIR: undefined };
        // The default folder is under the temporary root, and still refused.
        expect(isTemporary(join(home, ".cesium-bench"), own), tmp).toBe(false);
        // So is anything under a root that is the home folder or its parent.
        expect(isTemporary(join(home, "elsewhere"), own), tmp).toBe(false);
        env = own;
        const r = await json(
          "device",
          "enroll",
          "--alias",
          "laptop-a",
          "--fake",
        );
        expect(r.body, tmp).toMatchObject({ enrolled: false, fake: true });
        expect(existsSync(join(home, ".cesium-bench")), tmp).toBe(false);
      }
      // With an ordinary temporary root, the default folder is still refused
      // and another temporary folder is fine.
      process.env.TMPDIR = saved ?? tmpdir();
      const own = { ...env, HOME: join(dir, "home") };
      expect(isTemporary(join(dir, "home", ".cesium-bench"), own)).toBe(false);
      expect(
        isTemporary(join(dir, "other"), { ...own, HOME: "/nonexistent-home" }),
      ).toBe(true);
    } finally {
      if (saved === undefined) {
        delete process.env.TMPDIR;
      } else {
        process.env.TMPDIR = saved;
      }
    }
  });

  it("says when the live hardware differs from enrollment", async () => {
    enroll("laptop-a");
    const { body } = await json("device", "show", "--fake");
    expect(body.hardwareChanged).toEqual(
      expect.arrayContaining(["platform", "cpu", "memoryGiB"]),
    );
  });

  it("lists runs of other machines, and runs from before ids", async () => {
    const put = (name: string, body: Json) =>
      writeFileSync(join(results, `${name}.json`), JSON.stringify(body));
    put("2026-11-10T09-00-00-000Z", { environment: environmentOf(), runs: [] });
    put("2026-11-12T09-00-00-000Z-win-nvidia", {
      machine: "win-nvidia",
      environment: environmentOf(),
      runs: [],
    });
    const { body } = await json("device", "list");
    expect(
      body.devices.map((d: Json) => [d.alias, d.enrolled, d.runs]),
    ).toEqual(
      expect.arrayContaining([
        [null, false, 1],
        ["win-nvidia", false, 1],
      ]),
    );
  });
});
