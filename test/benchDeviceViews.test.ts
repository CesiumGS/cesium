// Trends, charts, baselines and alerts keep devices apart (CS-738): series per
// device and configuration family, version and hardware change marks, the
// timing health bar, facets, per-series change points and alerts (one commit
// range that moves two devices is one alert naming both), what the Overview
// says when devices agree or don't, Compare's refusal across devices, and the
// handbook build's refusal of a device ID, a hardware object or a
// configuration. Every device, key and run here is made up.
import { describe, expect, it } from "vitest";
import {
  ALERT_METRICS,
  describeDevices,
  detectAlerts,
  triageOf,
  groupAlerts,
} from "../bench/suite/changepoints.mjs";
import {
  findDeviceData,
  localDeviceValues,
} from "../bench/suite/deviceGuard.mjs";
import { summarizeRun } from "../bench/suite/report.mjs";
import {
  acrossDevices,
  activeFacets,
  ALL,
  changesIn,
  crossDevice,
  deviceKeys,
  devicesOf,
  facetOptions,
  NO_FACETS,
  passesFacets,
  seriesOf,
  timingHealth,
} from "../bench/suite/series.mjs";
import type { Cell, Summary } from "../bench/suite/data.ts";
import {
  panelOf,
  passes,
  seriesIn,
  type PanelContext,
  type RunFilter,
} from "../bench/suite/views/trendsModel.ts";

const DAY = 24 * 3_600_000;
const START = Date.parse("2026-11-01T00:00:00Z");

/** Three made-up devices: two laptops of one class and a desktop. */
const DEVICES = [
  { id: "aaaaaaaaaaaaaaaaaaaaaaaaa2", alias: "laptop-a", hour: 0 },
  { id: "bbbbbbbbbbbbbbbbbbbbbbbbb3", alias: "desktop-b", hour: 6 },
  { id: "cccccccccccccccccccccccc44", alias: "laptop-c", hour: 12 },
] as const;
const CLASSES: Record<string, string> = {
  "laptop-a": "examplevendor-gen-3-laptop",
  "desktop-b": "othervendor-gen-9-desktop",
  "laptop-c": "examplevendor-gen-3-laptop",
};

/** Deterministic noise, small beside a 30% step. */
const NOISE = [0, 0.05, -0.05, 0.02, -0.03, 0.04, -0.02, 0.03, -0.04, 0.01];

const sample = (median: number) => ({
  median,
  low: median * 0.98,
  high: median * 1.02,
  values: [0.97, 0.99, 1, 1.01, 1.03].map((f) => median * f),
});
const cell = (config: string, median: number): Cell => ({
  scene: "tiles",
  scenario: "cold-orbit",
  title: "Tiles",
  config,
  metrics: { cpuP50: sample(median) },
});

interface Options {
  /** Step this much (a factor) from run `step` on, for the 2.0 configuration. */
  factor?: number;
  step?: number;
  /** Commit index shift, so two devices measure different commits. */
  shift?: number;
  power?: "ac" | "battery";
  browser?: string;
  hardwareKey?: string;
  seriesKey?: string;
  configKey?: string;
}

/** One run of a device, at run index `i`. */
function run(
  device: (typeof DEVICES)[number],
  i: number,
  {
    factor = 1,
    step = 6,
    shift = 0,
    power = "ac",
    browser = "Example Browser 142.0.1",
    hardwareKey = `hw-${device.alias}-0000000`,
    seriesKey = `series-${device.alias}`,
    configKey = `config-${device.alias}-${browser}`,
  }: Options = {},
): Summary {
  const date = new Date(START + i * DAY + device.hour * 3_600_000);
  const commit = `${String(i + shift).padStart(2, "0")}`.padEnd(40, "0");
  const next = NOISE[i % NOISE.length]!;
  const cand = (10 + next) * (i >= step ? factor : 1);
  return {
    name: `${date.toISOString().replace(/[:.]/g, "-")}-${device.alias}.json`,
    id: `${date.toISOString().replace(/[:.]/g, "-")}-${device.alias}`,
    date: date.toISOString(),
    commit,
    dirty: false,
    purpose: "baseline",
    tags: [],
    hardware: "Example GPU",
    machine: device.alias,
    device: {
      id: device.id,
      alias: device.alias,
      class: CLASSES[device.alias]!,
      hardwareKey,
    },
    configKey,
    seriesKey,
    configuration: { os: "darwin 25", browser, browserMode: "headless" },
    state: { power },
    power,
    configs: ["1.x", "2.0"],
    repetitions: 5,
    baseline: "1.x",
    candidate: "2.0",
    validity: { valid: 2, warning: 0, invalid: 0 },
    scenes: [cell("1.x", 20), cell("2.0", cand)],
  } as Summary;
}

/** Twelve runs on each device; the 2.0 step is the same on the given devices. */
function store(steps: Record<string, Options> = {}, count = 12): Summary[] {
  return DEVICES.flatMap((device) =>
    Array.from({ length: count }, (_, i) =>
      run(device, i, steps[device.alias] ?? {}),
    ),
  ).sort((a, b) => a.date.localeCompare(b.date));
}

describe("series: a device and its configuration family", () => {
  it("draws one series per device, and a switch of power source doesn't split one", () => {
    const runs = store();
    // Laptop A spends its second half on battery: same device, same family.
    const switched = runs.map((s) =>
      s.device!.alias === "laptop-a" && s.date > "2026-11-07"
        ? {
            ...s,
            state: { power: "battery" as const },
            power: "battery" as const,
          }
        : s,
    );
    const series = seriesOf(switched);
    expect(series.map((s) => s.alias).sort()).toEqual([
      "desktop-b",
      "laptop-a",
      "laptop-c",
    ]);
    expect(series.find((s) => s.alias === "laptop-a")!.runs).toHaveLength(12);
    expect(series.every((s) => s.label === s.alias)).toBe(true);
  });

  it("splits a device's other configuration into its own series, named by what differs", () => {
    const runs = [
      ...store(),
      ...Array.from({ length: 3 }, (_, i) =>
        run(DEVICES[0], 20 + i, {
          seriesKey: "series-laptop-a-other",
          configKey: "config-laptop-a-other",
        }),
      ).map((s) => ({
        ...s,
        configuration: { ...s.configuration, browserMode: "headed" },
      })),
    ];
    const mine = seriesOf(runs).filter((s) => s.alias === "laptop-a");
    expect(mine).toHaveLength(2);
    expect(mine.map((s) => s.label).sort()).toEqual([
      "laptop-a · headed",
      "laptop-a · headless",
    ]);
  });

  it("keeps runs from before devices under their machine or GPU", () => {
    const legacy = (i: number, machine?: string) =>
      ({
        ...run(DEVICES[0], i),
        device: undefined,
        configKey: undefined,
        seriesKey: undefined,
        configuration: undefined,
        state: undefined,
        machine,
        hardware: machine ? "GPU one" : "GPU two",
      }) as Summary;
    const runs = [legacy(0, "mac-apple"), legacy(1, "mac-apple"), legacy(2)];
    const keys = deviceKeys(runs);
    expect(new Set(keys.values()).size).toBe(2);
    expect(seriesOf(runs).map((s) => s.alias)).toEqual([
      "GPU two",
      "mac-apple",
    ]);
  });

  it("reads a run with no device ID under the device that holds its alias", () => {
    const earlier = { ...run(DEVICES[0], 0), device: undefined } as Summary;
    const later = run(DEVICES[0], 1);
    const keys = deviceKeys([earlier, later]);
    expect(keys.get(earlier)).toBe(keys.get(later));
  });
});

describe("marks on a series' line", () => {
  it("marks a version change, and not as a new series", () => {
    const runs = [
      ...Array.from({ length: 4 }, (_, i) => run(DEVICES[0], i)),
      ...Array.from({ length: 4 }, (_, i) =>
        run(DEVICES[0], 4 + i, {
          browser: "Example Browser 143.0.2",
          configKey: "config-laptop-a-143",
        }),
      ),
    ];
    expect(seriesOf(runs)).toHaveLength(1);
    expect(changesIn(runs)).toEqual([
      { index: 4, kind: "version", label: "browser 142 → 143" },
    ]);
  });

  it("marks a hardware change, with the fields the run recorded", () => {
    const runs = [
      run(DEVICES[0], 0),
      run(DEVICES[0], 1),
      {
        ...run(DEVICES[0], 2, { hardwareKey: "hw-laptop-a-upgraded" }),
        device: {
          ...run(DEVICES[0], 2, { hardwareKey: "hw-laptop-a-upgraded" })
            .device!,
          hardwareChanged: ["memoryGiB"],
        },
      },
    ];
    expect(changesIn(runs)).toEqual([
      { index: 2, kind: "hardware", label: "hardware changed (memoryGiB)" },
    ]);
  });

  it("marks the changes on the panel's chart", () => {
    const runs = [
      ...Array.from({ length: 4 }, (_, i) => run(DEVICES[0], i)),
      ...Array.from({ length: 4 }, (_, i) =>
        run(DEVICES[0], 4 + i, {
          browser: "Example Browser 143.0.2",
          configKey: "config-laptop-a-143",
        }),
      ),
    ];
    const ctx: PanelContext = {
      runs,
      keys: deviceKeys(runs),
      configs: ["1.x", "2.0"],
      base: "1.x",
      cand: "2.0",
      pin: "",
    };
    const panel = panelOf(ctx, { key: "cpuP50", scene: "*", headline: false })!;
    expect(panel.html).toContain("browser 142 → 143");
  });
});

describe("the timing health bar", () => {
  it("fails a run on battery, hot or on a busy machine, and says why", () => {
    const ok = run(DEVICES[0], 0);
    expect(timingHealth(ok)).toMatchObject({ ok: true, reasons: [] });
    expect(timingHealth({ ...ok, state: { power: "battery" } })).toMatchObject({
      ok: false,
      reasons: ["on battery"],
    });
    expect(
      timingHealth({ ...ok, state: { power: "ac", thermal: "serious" } })
        .reasons,
    ).toEqual(["thermal state serious"]);
    expect(
      timingHealth({ ...ok, busyMachine: "measured on a busy machine: load 3" })
        .ok,
    ).toBe(false);
  });

  it("passes a run that recorded nothing it could fail", () => {
    const old = { ...run(DEVICES[0], 0), state: undefined, power: undefined };
    expect(timingHealth(old as Summary)).toEqual({
      ok: true,
      reasons: [],
      unknown: ["power"],
    });
  });

  it("hides failing runs by default, and shows them when told", () => {
    const runs = store();
    const slow = runs.map((s, i) =>
      i % 5 === 0 ? { ...s, state: { power: "battery" as const } } : s,
    );
    const filter = (hideUnhealthy: boolean): RunFilter => ({
      facets: NO_FACETS,
      keys: deviceKeys(slow),
      hideInvalid: false,
      hideUnhealthy,
      showSweeps: false,
    });
    const hidden = slow.filter((s) => passes(s, filter(true)));
    expect(hidden.length).toBeLessThan(slow.length);
    expect(hidden.every((s) => s.state?.power === "ac")).toBe(true);
    expect(slow.filter((s) => passes(s, filter(false)))).toHaveLength(
      slow.length,
    );
  });
});

describe("facets by device, hardware class and configuration", () => {
  const runs = store();
  const keys = deviceKeys(runs);

  it("lists what each facet can pick, most runs first", () => {
    const options = facetOptions(runs, keys);
    expect(options.device.map(([, label]) => label).sort()).toEqual([
      "desktop-b",
      "laptop-a",
      "laptop-c",
    ]);
    expect(options.hardwareClass.map(([value]) => value)).toEqual([
      "examplevendor-gen-3-laptop",
      "othervendor-gen-9-desktop",
    ]);
    expect(options.os).toEqual([["darwin", "darwin"]]);
    expect(options.browser).toEqual([["Example Browser", "Example Browser"]]);
  });

  it("filters by device, by class and by configuration", () => {
    const device = [...keys].find(([s]) => s.device!.alias === "desktop-b")![1];
    expect(
      runs
        .filter((s) => passesFacets(s, { device }, keys))
        .map((s) => s.device!.alias),
    ).toEqual(Array(12).fill("desktop-b"));
    expect(
      new Set(
        runs
          .filter((s) =>
            passesFacets(
              s,
              { hardwareClass: "examplevendor-gen-3-laptop" },
              keys,
            ),
          )
          .map((s) => s.device!.alias),
      ),
    ).toEqual(new Set(["laptop-a", "laptop-c"]));
    expect(
      runs.filter((s) => passesFacets(s, { os: "windows" }, keys)),
    ).toEqual([]);
    expect(activeFacets({ device, os: ALL })).toBe(1);
  });

  it("lists the devices with their latest run, never a fingerprint", () => {
    const rows = devicesOf(runs, keys);
    expect(rows.map((r) => r.alias).sort()).toEqual([
      "desktop-b",
      "laptop-a",
      "laptop-c",
    ]);
    expect(rows.every((r) => r.enrolled && r.runs === 12)).toBe(true);
    // A row has the device's alias and class, never its hardware key.
    expect(
      JSON.stringify(rows.map(({ last: _last, ...row }) => row)),
    ).not.toContain("hw-laptop");
  });
});

describe("Trends panels on a three-device store", () => {
  const runs = store({
    "laptop-a": { factor: 1.3 },
    "desktop-b": { factor: 0.8 },
  });
  const ctx: PanelContext = {
    runs,
    keys: deviceKeys(runs),
    configs: ["1.x", "2.0"],
    base: "1.x",
    cand: "2.0",
    pin: "",
  };

  it("draws every device's ratio on one chart, each its own, never combined", () => {
    expect(seriesIn(ctx)).toHaveLength(3);
    const panel = panelOf(ctx, { key: "cpuP50", scene: "*", headline: true })!;
    expect(panel.ratios?.map((r) => r.label).sort()).toEqual([
      "desktop-b",
      "laptop-a",
      "laptop-c",
    ]);
    expect(panel.ratio).toBeUndefined();
    const byDevice = Object.fromEntries(
      panel.ratios!.map((r) => [r.label, r.ratio[0]]),
    );
    // 2.0 over 1.x: 13/20, 8/20 and 10/20 of their own baselines.
    expect(byDevice["laptop-a"]).toBeCloseTo(0.65, 1);
    expect(byDevice["desktop-b"]).toBeCloseTo(0.4, 1);
    expect(byDevice["laptop-c"]).toBeCloseTo(0.5, 1);
    for (const alias of ["laptop-a", "desktop-b", "laptop-c"]) {
      expect(panel.html).toContain(alias);
    }
  });

  it("gives an absolute value a panel and an axis of its own per device", () => {
    const panels = seriesIn(ctx).map((one) =>
      panelOf(ctx, {
        key: "cpuP50",
        scene: "*",
        headline: false,
        series: one.id,
      })!,
    );
    expect(panels.map((p) => p.series).sort()).toEqual([
      "desktop-b",
      "laptop-a",
      "laptop-c",
    ]);
    // Each draws only its own device's runs.
    for (const p of panels) {
      expect(p.runs).toHaveLength(12);
      expect(new Set(p.runs.map((r) => r.device!.alias))).toEqual(
        new Set([p.series]),
      );
    }
  });

  it("is the chart it was with one device", () => {
    const one = store().filter((s) => s.device!.alias === "laptop-a");
    const solo: PanelContext = { ...ctx, runs: one, keys: deviceKeys(one) };
    const panel = panelOf(solo, {
      key: "cpuP50",
      scene: "*",
      headline: false,
    })!;
    expect(panel.series).toBeUndefined();
    expect(panel.runs).toHaveLength(12);
  });
});

describe("control bands, change points and alerts per series", () => {
  it("finds a step on the devices it moved and not on the one it didn't", () => {
    const runs = store({
      "laptop-a": { factor: 1.3 },
      "desktop-b": { factor: 1.3 },
    });
    const alerts = detectAlerts(runs, ALERT_METRICS).filter(
      (a) => a.config === "2.0",
    );
    expect(alerts.map((a) => a.device).sort()).toEqual([
      "desktop-b",
      "laptop-a",
    ]);
    for (const a of alerts) {
      expect(a.kind).toBe("regression");
      expect(a.change).toBeGreaterThan(1.25);
      // The id names the series, not only the GPU the devices share.
      expect(a.id).toContain(a.device);
    }
    expect(new Set(alerts.map((a) => a.id)).size).toBe(2);
  });

  it("groups one commit range that moves two devices into one alert naming both", () => {
    const runs = store({
      "laptop-a": { factor: 1.3 },
      "desktop-b": { factor: 1.3 },
    });
    const groups = groupAlerts(
      detectAlerts(runs, ALERT_METRICS).filter((a) => a.config === "2.0"),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.devices.sort()).toEqual(["desktop-b", "laptop-a"]);
    expect(groups[0]!.alerts).toHaveLength(2);
    expect(
      describeDevices(groups[0]!.devices, [
        "laptop-a",
        "desktop-b",
        "laptop-c",
      ]),
    ).toBe(
      `on ${groups[0]!.devices[0]} and ${groups[0]!.devices[1]} (2 of 3 devices; not on laptop-c)`,
    );
  });

  it("groups devices that measured different commits when their ranges overlap in time", () => {
    // Desktop B runs the commit after laptop A's at each step: the commits
    // differ, the dates overlap.
    const runs = store({
      "laptop-a": { factor: 1.3 },
      "desktop-b": { factor: 1.3, shift: 1 },
    });
    const alerts = detectAlerts(runs, ALERT_METRICS).filter(
      (a) => a.config === "2.0",
    );
    expect(alerts[0]!.range.to.commit).not.toBe(alerts[1]!.range.to.commit);
    expect(groupAlerts(alerts)).toHaveLength(1);
  });

  it("keeps two devices' changes apart when their ranges don't overlap", () => {
    const runs = store({
      "laptop-a": { factor: 1.3, step: 3 },
      "desktop-b": { factor: 1.3, step: 9 },
    });
    const alerts = detectAlerts(runs, ALERT_METRICS).filter(
      (a) => a.config === "2.0",
    );
    expect(alerts).toHaveLength(2);
    expect(groupAlerts(alerts)).toHaveLength(2);
  });

  it("never lets one device's alerts join over different ranges", () => {
    const runs = store({ "laptop-a": { factor: 1.3 } }, 12);
    const a = detectAlerts(runs, ALERT_METRICS).filter(
      (x) => x.config === "2.0",
    );
    expect(a).toHaveLength(1);
    const twin = {
      ...a[0]!,
      range: { ...a[0]!.range, to: { ...a[0]!.range.to, commit: "z" } },
    };
    expect(groupAlerts([a[0]!, twin])).toHaveLength(2);
  });

  it("doesn't mix two devices' runs in one series, whatever their order", () => {
    // Laptop A runs 10 and desktop B runs 20 for the same configuration:
    // interleaved in one series that is a step on every run; apart, flat.
    const flat = (device: (typeof DEVICES)[number], median: number) =>
      Array.from({ length: 10 }, (_, i) => {
        const s = run(device, i);
        return { ...s, scenes: [cell("1.x", 20), cell("2.0", median)] };
      });
    const runs = [...flat(DEVICES[0], 10), ...flat(DEVICES[1], 20)].sort(
      (a, b) => a.date.localeCompare(b.date),
    );
    expect(
      detectAlerts(runs, ["cpuP50"]).filter((a) => a.config === "2.0"),
    ).toEqual([]);
  });

  it("keeps the triage id of a series from before devices", () => {
    const legacy = Array.from({ length: 12 }, (_, i) => ({
      ...run(DEVICES[0], i, { factor: 1.3 }),
      device: undefined,
      configKey: undefined,
      seriesKey: undefined,
      configuration: undefined,
      state: undefined,
    })) as Summary[];
    const [alert] = detectAlerts(legacy, ["cpuP50"]).filter(
      (a) => a.config === "2.0",
    );
    expect(alert!.id).toMatch(/^cpuP50\|tiles\|2\.0\|Example GPU\|/);
  });

  /** A run as made before devices: no device record or keys, the alias kept as `machine`. */
  const legacyRun = (
    device: (typeof DEVICES)[number],
    i: number,
    options: Options = {},
  ) =>
    ({
      ...run(device, i, options),
      device: undefined,
      configKey: undefined,
      seriesKey: undefined,
      configuration: undefined,
      state: undefined,
    }) as Summary;
  const steppedAlerts = (runs: Summary[]) =>
    detectAlerts(runs, ["cpuP50"]).filter((a) => a.config === "2.0");

  it("applies triage saved under the old GPU-ending id to a device-record series", () => {
    const runs = Array.from({ length: 12 }, (_, i) =>
      run(DEVICES[0], i, { factor: 1.3 }),
    );
    const [alert] = steppedAlerts(runs);
    expect(alert!.id).not.toBe(alert!.legacyId);
    expect(alert!.legacyId).toMatch(/^cpuP50\|tiles\|2\.0\|Example GPU\|/);
    // The same change, the same commit range: the id before devices.
    expect(alert!.legacyId.split("|").at(-1)).toBe(alert!.id.split("|").at(-1));
    const old = { status: "expected" };
    expect(triageOf({ [alert!.legacyId]: old }, alert!)).toBe(old);
    // Triage under the new id wins, and is where a new save goes.
    const fresh = { status: "fixed" };
    expect(
      triageOf({ [alert!.legacyId]: old, [alert!.id]: fresh }, alert!),
    ).toBe(fresh);
    expect(triageOf({}, alert!)).toBeUndefined();
  });

  it("splits a series that mixes runs from before devices and device runs at the boundary", () => {
    const runs = [
      ...Array.from({ length: 12 }, (_, i) =>
        legacyRun(DEVICES[0], i, { factor: 1.3 }),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        run(DEVICES[0], i + 12, { factor: 1.3, step: 18 }),
      ),
    ];
    const alerts = steppedAlerts(runs);
    expect(alerts).toHaveLength(2);
    const old = alerts.find((a) => a.id === a.legacyId)!;
    const current = alerts.find((a) => a.id !== a.legacyId)!;
    expect(old.id).toMatch(/^cpuP50\|tiles\|2\.0\|Example GPU\|/);
    expect(current.id).toContain("|laptop-a~series-");
    // Triage saved before devices reaches only the alert that was there.
    const triage = { [old.id]: { status: "expected" } };
    expect(triageOf(triage, old)?.status).toBe("expected");
    expect(triageOf(triage, current)).toBeUndefined();
  });

  it("gives two aliases that share a GPU their own ids from before devices, and keeps their triage", () => {
    const runs = [DEVICES[0], DEVICES[1]]
      .flatMap((d) =>
        Array.from({ length: 12 }, (_, i) => legacyRun(d, i, { factor: 1.3 })),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    const alerts = steppedAlerts(runs);
    expect(alerts).toHaveLength(2);
    // The same commit range, but not the same id.
    expect(new Set(alerts.map((a) => a.id)).size).toBe(2);
    expect(alerts.map((a) => a.id.split("|")[3]).sort()).toEqual([
      "Example GPU~desktop-b",
      "Example GPU~laptop-a",
    ]);
    // The old id they shared still reaches both, so saved triage applies.
    expect(new Set(alerts.map((a) => a.legacyId)).size).toBe(1);
    const triage = { [alerts[0]!.legacyId]: { status: "acknowledged" } };
    for (const a of alerts) {
      expect(triageOf(triage, a)?.status).toBe("acknowledged");
    }
  });

  it("keeps a series through a version change the family ignores", () => {
    const runs = Array.from({ length: 12 }, (_, i) =>
      run(DEVICES[0], i, {
        factor: 1.3,
        ...(i >= 6
          ? { browser: "Example Browser 143.0.2", configKey: "config-143" }
          : {}),
      }),
    );
    const alerts = detectAlerts(runs, ["cpuP50"]).filter(
      (a) => a.config === "2.0",
    );
    // One series, so one change point, at the step (and the version change).
    expect(alerts).toHaveLength(1);
  });
});

describe("the Overview across devices", () => {
  const entry = (device: string, ratio: number, better = 3, worse = 0) => ({
    device,
    ratio,
    better,
    worse,
  });

  it("says the devices agree, with the range of their own changes", () => {
    const verdict = acrossDevices([
      entry("laptop-a", 0.7),
      entry("desktop-b", 0.8),
      entry("laptop-c", 0.75),
    ]);
    expect(verdict.tone).toBe("faster");
    expect(verdict.text).toBe("1.3× to 1.4× faster on all 3 devices");
  });

  it("says Mixed, naming each side, and never averages", () => {
    const verdict = acrossDevices([
      entry("laptop-a", 0.7),
      entry("desktop-b", 0.8),
      entry("laptop-c", 1.4, 0, 3),
    ]);
    expect(verdict).toEqual({
      tone: "mixed",
      text: "Mixed: faster on laptop-a and desktop-b, slower on laptop-c",
    });
    expect(verdict.text).not.toMatch(/\d/);
  });

  it("reads a metric with a noun, and a device with no comparison", () => {
    expect(
      acrossDevices(
        [
          entry("laptop-a", 0.8),
          entry("desktop-b", 0.9),
          entry("laptop-c", NaN),
        ].map((e) => (Number.isNaN(e.ratio) ? { ...e, ratio: undefined } : e)),
        { noun: "data" },
      ).text,
    ).toBe("10% to 20% less data on all 2 devices (no comparison on laptop-c)");
  });

  it("calls a change nobody can tell from none a no clear change", () => {
    expect(
      acrossDevices([
        entry("laptop-a", 0.99, 0, 0),
        entry("desktop-b", 1.01, 0, 0),
      ]),
    ).toEqual({
      tone: "unclear",
      text: "No clear change on all 2 devices",
    });
  });
});

describe("Compare across devices", () => {
  it("refuses two runs from different devices, naming both", () => {
    const a = run(DEVICES[0], 5);
    const b = run(DEVICES[1], 5);
    const keys = deviceKeys([a, b]);
    expect(crossDevice(a, b, keys)).toEqual({
      refused: true,
      devices: ["laptop-a", "desktop-b"],
    });
  });

  it("compares two runs of one device", () => {
    const a = run(DEVICES[0], 4);
    const b = run(DEVICES[0], 5);
    expect(crossDevice(a, b, deviceKeys([a, b])).refused).toBe(false);
  });

  it("places an old run by its alias, and never beside another device's", () => {
    const old = { ...run(DEVICES[0], 1), device: undefined } as Summary;
    const other = run(DEVICES[1], 1);
    expect(crossDevice(old, other, deviceKeys([old, other])).refused).toBe(
      true,
    );
  });
});

describe("the summary carries what the views facet by, and no fingerprint", () => {
  it("keeps the hardware key, the versions and the state before the run", () => {
    const summary = summarizeRun({
      date: "2026-11-05T00:00:00.000Z",
      commit: "c".repeat(40),
      runs: [],
      environment: { adapter: { description: "Example GPU" } },
      device: {
        id: DEVICES[0].id,
        alias: "laptop-a",
        class: "examplevendor-gen-3-laptop",
        hardware: {
          platform: "examplos-arm64",
          cpu: "Example CPU",
          cores: 10,
          memoryGiB: 32,
          gpus: [
            {
              vendor: "examplevendor",
              architecture: "gen-3",
              description: "Example GPU",
            },
          ],
          form: "laptop",
          source: "os",
        },
        hardwareKey: "hw-0123456789abcd",
        hardwareChanged: { enrolledKey: "hw-old", fields: ["memoryGiB"] },
      },
      configuration: {
        os: "darwin 25",
        browser: "Example Browser 142.0.1",
        browserMode: "headless",
        browserArgs: ["--example-flag"],
        gpuDriver: "1.2",
        powerPlan: "balanced",
        viewport: "1280x720",
        configKey: "config-0123456789",
        seriesKey: "series-0123456789",
      },
      state: {
        before: {
          power: "ac",
          thermal: "nominal",
          loadAverage: [0.2, 0.1, 0.1],
        },
        during: { gpuClockMHz: [1, 2, 3] },
      },
    } as unknown as Parameters<typeof summarizeRun>[0]) as Summary;
    expect(summary.device).toEqual({
      id: DEVICES[0].id,
      alias: "laptop-a",
      class: "examplevendor-gen-3-laptop",
      hardwareKey: "hw-0123456789abcd",
      hardwareChanged: ["memoryGiB"],
    });
    expect(summary.configuration).toEqual({
      os: "darwin 25",
      browser: "Example Browser 142.0.1",
      browserMode: "headless",
      browserArgs: ["--example-flag"],
      gpuDriver: "1.2",
      powerPlan: "balanced",
    });
    expect(summary.state).toEqual({
      power: "ac",
      thermal: "nominal",
      loadAverage: [0.2, 0.1, 0.1],
    });
    // Never the hardware itself.
    expect(JSON.stringify(summary)).not.toMatch(
      /gpus|memoryGiB":32|Example CPU/,
    );
  });
});

describe("the handbook build refuses device data", () => {
  it("refuses a device ID", () => {
    expect(
      findDeviceData(`{"device":{"id":"${DEVICES[0].id}","alias":"laptop-a"}}`),
    ).toEqual(["a device ID (an id of 26 base32 characters)"]);
  });

  it("refuses a hardware object", () => {
    const html = `<script>const d = {"platform":"examplos-arm64","cores":10,"gpus":[{"vendor":"v","architecture":"a"}]}</script>`;
    expect(findDeviceData(html)).toContain(
      "a hardware object (gpus, memory or cores)",
    );
  });

  it("refuses a configuration and its keys", () => {
    const found = findDeviceData(
      `{"configuration":{"browserArgs":["--x"],"powerPlan":"balanced"},"configKey":"0123456789abcdef","seriesKey":"0123456789abcdef"}`,
    );
    expect(found).toEqual(
      expect.arrayContaining([
        'a configuration key (a "configKey" field)',
        'a configuration series key (a "seriesKey" field)',
        'a configuration (a "browserArgs" field)',
        'a configuration (a "powerPlan" field)',
      ]),
    );
  });

  it("refuses a value this machine's files hold, and never prints it", () => {
    const secret = "0123456789abcdef0123456789";
    const found = findDeviceData(`<p>run ${secret}</p>`, {
      values: new Map([[secret, "a device ID from the results"]]),
    });
    expect(found).toEqual(["a device ID from the results"]);
    expect(JSON.stringify(found)).not.toContain(secret);
  });

  it("takes an alias and a class, and the handbook's prose", () => {
    expect(
      findDeviceData(
        `<p>laptop-a is examplevendor-gen-3-laptop. A series is a device and a configuration; hardwareKey and configKey are in the design.</p>`,
      ),
    ).toEqual([]);
  });

  it("reads this machine's device and results for values to look for", () => {
    const values = localDeviceValues({
      env: {
        BENCH_DEVICE_DIR: "/nonexistent-dir",
        BENCH_RESULTS: "/nonexistent",
      },
    });
    expect(values.size).toBe(0);
  });

  it("refuses it in the build itself, before the page is written", async () => {
    const config = (await import("../handbook/vite.config.ts")).default;
    const plugin = (config.plugins as Array<{ name?: string }>).find(
      (p) => p?.name === "handbook-inline-into-page",
    ) as unknown as {
      generateBundle: (
        this: { error: (message: string) => never },
        options: object,
        bundle: Record<string, unknown>,
      ) => Promise<void> | void;
    };
    const build = (source: string) =>
      plugin.generateBundle.call(
        {
          error: (message: string) => {
            throw new Error(message);
          },
        },
        {},
        { "index.html": { type: "asset", source } },
      );
    await expect(
      Promise.resolve().then(() =>
        build(
          `<html><body><script>var d={"hardwareKey":"0123456789abcdef"}</script></body></html>`,
        ),
      ),
    ).rejects.toThrow(/the page would hold a hardware key/);
    await expect(
      Promise.resolve().then(() =>
        build(`<html><body>{"id":"${DEVICES[0].id}"}</body></html>`),
      ),
    ).rejects.toThrow(/the page would hold a device ID/);
  });
});
