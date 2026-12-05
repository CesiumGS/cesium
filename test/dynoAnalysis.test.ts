// `dyno analysis compare`, `trend` and `bisect` (CS-773), on fixture run
// summaries in a temporary results store, and on the fake target. Nothing
// measures and nothing needs a GPU.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT, dispatch } from "../bench/suite/commands/dispatch.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import { judge, sameDevice } from "../bench/suite/commands/analysis.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let results: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  results = mkdtempSync(join(tmpdir(), "dyno-analysis-"));
  mkdirSync(join(results, ".state"), { recursive: true });
  env = {
    ...process.env,
    BENCH_RESULTS: results,
    BENCH_DEVICE_DIR: join(results, ".device"),
    DYNO_STATE: join(results, ".state"),
    DYNO_FAKE: undefined,
  };
});
afterEach(() => rmSync(results, { recursive: true, force: true }));

async function dyno(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await dispatch(argv, {
    table: TABLE,
    env,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}
async function json(...argv: string[]): Promise<{ code: number; body: Json }> {
  const { code, out } = await dyno(...argv, "--json");
  return { code, body: JSON.parse(out) };
}

/** Five repetitions around `center`, a fixed pattern: ±0.5 percent. */
const around = (center: number) =>
  [1, 1.005, 0.995, 1.0025, 0.9975].map(
    (f) => Math.round(center * f * 1e4) / 1e4,
  );
const metric = (values: number[]) => ({
  n: values.length,
  median: [...values].sort((a, b) => a - b)[values.length >> 1],
  values,
});

type Cell = {
  scene: string;
  scenario?: string;
  metrics: Record<string, number[]>;
};

function put(id: string, cells: Cell[], over: Json = {}) {
  const config = over.candidate ?? "2.0@aaaaaaaaaa";
  const body = {
    id,
    date: over.date,
    purpose: "baseline",
    commit: over.commit ?? id.slice(0, 12),
    baseline: "1.147.0",
    candidate: config,
    device: { alias: "mac-apple", class: "apple-m2-laptop" },
    hardware: "Apple M2",
    validity: { valid: 5, warning: 0, invalid: 0 },
    configs: ["1.147.0", config],
    scenes: cells.map((c) => ({
      scene: c.scene,
      scenario: c.scenario ?? "cold-orbit",
      config,
      warnings: 0,
      metrics: Object.fromEntries(
        Object.entries(c.metrics).map(([k, v]) => [k, metric(v)]),
      ),
    })),
    ...over,
  };
  writeFileSync(join(results, `${id}.summary.json`), JSON.stringify(body));
}

const FIRST = "2026-11-10T09-00-00-000Z-mac-apple";
const SECOND = "2026-11-12T09-00-00-000Z-mac-apple";

describe("dyno analysis compare", () => {
  beforeEach(() => {
    put(
      FIRST,
      [
        {
          scene: "tiles",
          metrics: {
            cpuP50: around(10),
            frameP95: [10, 14, 9, 13, 11],
            bytes: around(1000),
            settleMs: around(500),
          },
        },
        {
          scene: "terrain",
          metrics: { cpuP50: around(8), bytes: around(2000) },
        },
      ],
      { date: "2026-11-10T09:00:00.000Z", candidate: "2.0@1111111111" },
    );
    put(
      SECOND,
      [
        {
          scene: "tiles",
          metrics: {
            cpuP50: around(8),
            frameP95: [11, 9, 13, 10, 14],
            bytes: around(1200),
            settleMs: around(510),
          },
        },
        {
          scene: "terrain",
          metrics: { cpuP50: around(10), bytes: around(2000) },
        },
      ],
      { date: "2026-11-12T09:00:00.000Z", candidate: "2.0@2222222222" },
    );
  });

  it("gives faster, slower, mixed and can't tell per metric, each with a noise estimate", async () => {
    const { code, body } = await json(
      "analysis",
      "compare",
      FIRST,
      SECOND,
      "--metric",
      "cpuP50,frameP95,bytes,settleMs",
    );
    expect(code).toBe(EXIT.ok);
    expect(body).toMatchObject({
      api_version: 1,
      command: "analysis compare",
      ok: true,
      first: { id: FIRST },
      second: { id: SECOND },
      device: { alias: "mac-apple", same_by: "alias" },
      configuration: {
        which: "candidate",
        first: "2.0@1111111111",
        second: "2.0@2222222222",
      },
    });
    const by = Object.fromEntries(body.metrics.map((m: Json) => [m.metric, m]));
    // tiles 20% lower, terrain 25% higher: one scene each way.
    expect(by.cpuP50.verdict).toBe("mixed");
    expect(by.cpuP50.scenes).toEqual({ faster: 1, slower: 1, cant_tell: 0 });
    const tiles = by.cpuP50.cells.find((c: Json) => c.scene === "tiles");
    expect(tiles.verdict).toBe("faster");
    expect(tiles.ratio).toBeCloseTo(0.8, 2);
    expect(tiles.interval[0]).toBeLessThan(tiles.ratio);
    expect(tiles.interval[1]).toBeGreaterThan(tiles.ratio);
    expect(tiles.interval[1]).toBeLessThan(1);
    expect(tiles.noise.first).toBeGreaterThan(0);
    expect(tiles.noise.second).toBeGreaterThan(0);
    // 20% more bytes in tiles, the same in terrain.
    expect(by.bytes.verdict).toBe("slower");
    // A noisy metric whose spread covers the difference.
    expect(by.frameP95.verdict).toBe("cant-tell");
    expect(by.frameP95.cells[0].reason).toMatch(/interval spans 1/);
    // Tight runs, a 2% step: separated, but under the 3% that is called.
    expect(by.settleMs.verdict).toBe("cant-tell");
    expect(by.settleMs.cells[0].reason).toMatch(/under 3.0%/);
    expect(body.caveat).toMatch(/precision, not accuracy/);
  });

  it("prints a sentence per metric for a person, and no medians", async () => {
    const { code, out } = await dyno(
      "analysis",
      "compare",
      FIRST,
      SECOND,
      "--metric",
      "bytes",
    );
    expect(code).toBe(EXIT.ok);
    expect(out).toMatch(/^bytes: slower \(\+/m);
    expect(out).toMatch(/noise ±/);
    expect(out).toMatch(/Can't tell.*not that they match/);
  });

  it("leaves measured values out unless --values", async () => {
    const plain = await json("analysis", "compare", FIRST, SECOND);
    expect(JSON.stringify(plain.body)).not.toContain("medians");
    expect(plain.body.values_included).toBe(false);
    const withValues = await json(
      "analysis",
      "compare",
      FIRST,
      SECOND,
      "--metric",
      "bytes",
      "--values",
    );
    expect(withValues.body.values_included).toBe(true);
    expect(withValues.body.metrics[0].cells[0].medians).toEqual({
      first: expect.any(Number),
      second: expect.any(Number),
    });
  });

  it("can't tell with fewer than 3 repetitions, or a zero baseline", () => {
    expect(judge([10, 10], [20, 20])).toMatchObject({
      verdict: "cant-tell",
      reason: expect.stringMatching(/fewer than 3 repetitions/),
    });
    expect(judge([0, 0, 0], [1, 1, 1])).toMatchObject({
      verdict: "cant-tell",
      reason: expect.stringMatching(/zero/),
    });
    expect(judge(around(10), around(13)).verdict).toBe("slower");
    expect(judge(around(10), around(7)).verdict).toBe("faster");
    // The threshold is a parameter, not a verdict by itself.
    expect(judge(around(10), around(10.2), { minChange: 0.01 }).verdict).toBe(
      "slower",
    );
  });

  it("refuses runs from different devices, with exit 4 and both devices", async () => {
    const other = "2026-11-13T09-00-00-000Z-win-nvidia";
    put(other, [{ scene: "tiles", metrics: { cpuP50: around(5) } }], {
      date: "2026-11-13T09:00:00.000Z",
      device: { alias: "win-nvidia", class: "nvidia-desktop" },
      hardware: "NVIDIA GPU",
    });
    const { code, body } = await json("analysis", "compare", FIRST, other);
    expect(code).toBe(EXIT.refused);
    expect(body).toMatchObject({
      ok: false,
      error: "refused",
      first: { run: FIRST, device: { alias: "mac-apple" } },
      second: { run: other, device: { alias: "win-nvidia" } },
    });
    expect(body.message).toMatch(/different devices/);
    expect(body).not.toHaveProperty("metrics");
  });

  it("prints the raw hardware string only with --values", async () => {
    const other = "2026-11-13T09-00-00-000Z-win-nvidia";
    put(other, [{ scene: "tiles", metrics: { cpuP50: around(5) } }], {
      date: "2026-11-13T09:00:00.000Z",
      device: { alias: "win-nvidia", class: "nvidia-desktop" },
      hardware: "NVIDIA GPU",
    });
    const plain = await json("analysis", "compare", FIRST, other);
    expect(plain.body.first.device).not.toHaveProperty("hardware");
    expect(JSON.stringify(plain.body)).not.toMatch(/NVIDIA GPU|Apple M2/);
    const shown = await json("analysis", "compare", FIRST, other, "--values");
    expect(shown.body.second.device.hardware).toBe("NVIDIA GPU");
    const ok = await json("analysis", "compare", FIRST, SECOND);
    expect(ok.body.device).not.toHaveProperty("hardware");
    const okShown = await json(
      "analysis",
      "compare",
      FIRST,
      SECOND,
      "--values",
    );
    expect(okShown.body.device.hardware).toBe("Apple M2");
  });

  it("refuses two identical-looking machines whose device IDs differ, and accepts equal IDs", async () => {
    const same = { alias: "mac-apple", class: "apple-m2-laptop" };
    put(
      "2026-11-14T09-00-00-000Z-mac-apple",
      [{ scene: "tiles", metrics: { cpuP50: around(10) } }],
      {
        date: "2026-11-14T09:00:00.000Z",
        device: { ...same, id: "d-aaaaaaaa" },
      },
    );
    put(
      "2026-11-15T09-00-00-000Z-mac-apple",
      [{ scene: "tiles", metrics: { cpuP50: around(10) } }],
      {
        date: "2026-11-15T09:00:00.000Z",
        device: { ...same, id: "d-bbbbbbbb" },
      },
    );
    put(
      "2026-11-16T09-00-00-000Z-mac-apple",
      [{ scene: "tiles", metrics: { cpuP50: around(10) } }],
      {
        date: "2026-11-16T09:00:00.000Z",
        device: { ...same, id: "d-aaaaaaaa" },
      },
    );
    const a = "2026-11-14T09-00-00-000Z-mac-apple";
    const b = "2026-11-15T09-00-00-000Z-mac-apple";
    const c = "2026-11-16T09-00-00-000Z-mac-apple";
    expect((await json("analysis", "compare", a, b)).code).toBe(EXIT.refused);
    const ok = await json("analysis", "compare", a, c);
    expect(ok.code).toBe(EXIT.ok);
    expect(ok.body.device.same_by).toBe("id");
    expect(ok.body.notes.join(" ")).not.toMatch(/device ID can't/);
  });

  it("places no run that records no device", () => {
    expect(sameDevice({}, { device: { alias: "a" } })).toMatchObject({
      same: false,
      by: "none",
    });
    expect(
      sameDevice({ machine: "mac-apple" }, { device: { alias: "mac-apple" } }),
    ).toMatchObject({ same: true, by: "alias" });
  });

  it("notes a warning run, a busy machine and a differing configuration", async () => {
    put(
      "2026-11-17T09-00-00-000Z-mac-apple",
      [{ scene: "tiles", metrics: { cpuP50: around(10) } }],
      {
        date: "2026-11-17T09:00:00.000Z",
        validity: { valid: 3, warning: 2, invalid: 0 },
        quietBars: { gpu: { value: 40, default: 15, loosened: true } },
        configKey: "bbbb",
      },
    );
    put(
      "2026-11-18T09-00-00-000Z-mac-apple",
      [{ scene: "tiles", metrics: { cpuP50: around(10) } }],
      { date: "2026-11-18T09:00:00.000Z", configKey: "aaaa" },
    );
    const { body } = await json(
      "analysis",
      "compare",
      "2026-11-18T09-00-00-000Z-mac-apple",
      "2026-11-17T09-00-00-000Z-mac-apple",
    );
    const notes = body.notes.join("\n");
    expect(notes).toMatch(/second run has 2 warning/);
    expect(notes).toMatch(/busy machine \(loosened bars: gpu\)/);
    expect(body.trust.loosened_bars).toEqual(["gpu"]);
    expect(body.trust.by_run).toEqual({ first: [], second: ["gpu"] });
    const text = await dyno(
      "analysis",
      "compare",
      "2026-11-18T09-00-00-000Z-mac-apple",
      "2026-11-17T09-00-00-000Z-mac-apple",
    );
    expect(text.out).toMatch(/cpuP50: .* \(busy machine\)/);
    expect(notes).toMatch(/configurations differ/);
  });

  it("reads the baseline configuration with --config baseline", async () => {
    const { code, body } = await json(
      "analysis",
      "compare",
      FIRST,
      SECOND,
      "--config",
      "baseline",
    );
    // The fixtures only measure the candidate, so no scene has a baseline cell.
    expect(code).toBe(EXIT.problem);
    expect(body.message).toMatch(/no scene was measured in both runs/);
  });

  it("fails with a usage error for a missing run, an unknown metric, a bad option", async () => {
    expect((await dyno("analysis", "compare", FIRST)).code).toBe(EXIT.usage);
    const unknown = await json(
      "analysis",
      "compare",
      FIRST,
      SECOND,
      "--metric",
      "nope",
    );
    expect(unknown.code).toBe(EXIT.usage);
    expect(unknown.body.message).toMatch(/metrics with a verdict are/);
    expect(
      (await dyno("analysis", "compare", FIRST, SECOND, "--bogus")).code,
    ).toBe(EXIT.usage);
    expect(
      (await dyno("analysis", "compare", FIRST, SECOND, "--min-change", "7"))
        .code,
    ).toBe(EXIT.usage);
    expect((await dyno("analysis", "compare", FIRST, "../etc")).code).toBe(
      EXIT.usage,
    );
    const missing = await json("analysis", "compare", FIRST, "no-such-run");
    expect(missing.code).toBe(EXIT.problem);
    expect(missing.body.message).toMatch(/no run no-such-run/);
  });
});

describe("dyno analysis trend", () => {
  const day = (i: number) =>
    `2026-11-${String(i + 1).padStart(2, "0")}T09-00-00-000Z-mac-apple`;
  const date = (i: number) =>
    `2026-11-${String(i + 1).padStart(2, "0")}T09:00:00.000Z`;

  /** Twelve baseline runs, the metric stepping from 10 to 13 at the seventh. */
  function steps(
    centers: number[],
    over: (i: number) => Json = () => ({}),
    metricName = "cpuP50",
  ) {
    centers.forEach((c, i) =>
      put(day(i), [{ scene: "tiles", metrics: { [metricName]: around(c) } }], {
        date: date(i),
        commit: `${String(i).padStart(2, "0")}c0ffee0000`,
        candidate: `2.0@${String(i).padStart(10, "0")}`,
        ...over(i),
      }),
    );
  }

  it("lists the runs and the change point, with the runs either side and the noise", async () => {
    steps([10, 10.1, 9.9, 10.05, 10, 10.02, 13, 13.1, 12.9, 13.05, 13, 13.02]);
    const { code, body } = await json("analysis", "trend", "cpuP50");
    expect(code).toBe(EXIT.ok);
    expect(body).toMatchObject({
      api_version: 1,
      command: "analysis trend",
      ok: true,
      metric: "cpuP50",
      purpose: "baseline",
      runs_considered: 12,
      change_points: 1,
    });
    expect(body.series).toHaveLength(1);
    const [series] = body.series;
    expect(series).toMatchObject({
      scene: "tiles",
      setup: "2.0",
      status: "analyzed",
      device: { alias: "mac-apple" },
    });
    expect(series.runs).toHaveLength(12);
    expect(series.runs[0]).toMatchObject({
      run: day(0),
      commit: "00c0ffee0000",
    });
    expect(series.noise).toBeGreaterThan(0);
    const [change] = series.change_points;
    expect(change).toMatchObject({
      verdict: "slower",
      from: { run: day(5), commit: "05c0ffee0000" },
      to: { run: day(6), commit: "06c0ffee0000" },
      before: { runs: 6 },
      after: { runs: 6 },
    });
    expect(change.change).toBeGreaterThan(1.25);
    expect(change.p).toBeLessThan(0.05);
    expect(change.interval[0]).toBeGreaterThan(1);
    expect(series).not.toHaveProperty("medians");
  });

  it("calls an improvement faster, and finds none in a flat series", async () => {
    steps([13, 13.1, 12.9, 13.05, 13, 13.02, 10, 10.1, 9.9, 10.05, 10, 10.02]);
    const { body } = await json("analysis", "trend", "cpuP50");
    expect(body.series[0].change_points[0].verdict).toBe("faster");
    steps(Array.from({ length: 12 }, () => 10));
    const flat = await json("analysis", "trend", "cpuP50");
    expect(flat.body.change_points).toBe(0);
    expect(flat.body.series[0].change_points).toEqual([]);
  });

  it("counts runs with warnings or loosened bars, and keeps them in the series", async () => {
    steps(
      [10, 10.1, 9.9, 10.05, 10, 10.02, 13, 13.1, 12.9, 13.05, 13, 13.02],
      (i) =>
        i === 2
          ? { validity: { valid: 3, warning: 2, invalid: 0 } }
          : i === 7
            ? { quietBars: { gpu: { value: 40, default: 15, loosened: true } } }
            : {},
    );
    const { body } = await json("analysis", "trend", "cpuP50");
    expect(body.series[0].runs).toHaveLength(12);
    expect(body.series[0].trust).toEqual({
      runs_with_warnings: 1,
      runs_on_busy_machine: 1,
    });
    expect(body.series[0].change_points[0]).toHaveProperty("separated");
    const text = await dyno("analysis", "trend", "cpuP50");
    expect(text.out).toMatch(
      /1 run\(s\) with validity warnings and 1 measured on a busy machine/,
    );
  });

  it("says can't tell for a series with too few runs", async () => {
    steps([10, 10, 13, 13]);
    const { body } = await json("analysis", "trend", "cpuP50");
    expect(body.series[0]).toMatchObject({
      status: "too-few-runs",
      change_points: [],
    });
    expect(body.series[0].note).toMatch(/can't tell/);
  });

  it("keeps devices apart: a series each, and a change on one is not on the other", async () => {
    steps([10, 10.1, 9.9, 10.05, 10, 10.02, 13, 13.1, 12.9, 13.05, 13, 13.02]);
    for (let i = 0; i < 8; i++) {
      put(
        `2026-12-${String(i + 1).padStart(2, "0")}T09-00-00-000Z-win-nvidia`,
        [{ scene: "tiles", metrics: { cpuP50: around(4) } }],
        {
          date: `2026-12-${String(i + 1).padStart(2, "0")}T09:00:00.000Z`,
          device: { alias: "win-nvidia", class: "nvidia-desktop" },
          hardware: "NVIDIA GPU",
        },
      );
    }
    const { body } = await json("analysis", "trend", "cpuP50");
    expect(body.series.map((s: Json) => s.device.alias).sort()).toEqual([
      "mac-apple",
      "win-nvidia",
    ]);
    const win = body.series.find((s: Json) => s.device.alias === "win-nvidia");
    expect(win.runs).toHaveLength(8);
    expect(win.change_points).toEqual([]);
    const only = await json(
      "analysis",
      "trend",
      "cpuP50",
      "--device",
      "win-nvidia",
    );
    expect(only.body.series).toHaveLength(1);
    expect(only.body.series[0].device.alias).toBe("win-nvidia");
  });

  it("reads baseline runs by default, and --purpose all adds the rest", async () => {
    steps([10, 10, 10, 10, 10, 10], (i) => (i % 2 ? { purpose: "dev" } : {}));
    const baseline = await json("analysis", "trend", "cpuP50");
    expect(baseline.body.runs_considered).toBe(3);
    const all = await json("analysis", "trend", "cpuP50", "--purpose", "all");
    expect(all.body.runs_considered).toBe(6);
    const limited = await json(
      "analysis",
      "trend",
      "cpuP50",
      "--purpose",
      "all",
      "--limit",
      "4",
    );
    expect(limited.body.series[0].runs).toHaveLength(4);
  });

  it("filters by scene and setup, and shows medians only with --values", async () => {
    steps([10, 10, 10, 10, 10, 10]);
    expect(
      (await json("analysis", "trend", "cpuP50", "--scene", "nowhere")).body
        .series,
    ).toEqual([]);
    expect(
      (await json("analysis", "trend", "cpuP50", "--config", "1.147.0")).body
        .series,
    ).toEqual([]);
    const shown = await json("analysis", "trend", "cpuP50", "--values");
    expect(shown.body.series[0].medians).toHaveLength(6);
  });

  it("prints a summary for a person and refuses an unknown metric", async () => {
    steps([10, 10.1, 9.9, 10.05, 10, 10.02, 13, 13.1, 12.9, 13.05, 13, 13.02]);
    const { code, out } = await dyno("analysis", "trend", "cpuP50");
    expect(code).toBe(EXIT.ok);
    expect(out).toMatch(
      /cpuP50: 1 series from 12 baseline run\(s\); 1 change point/,
    );
    expect(out).toMatch(/slower \+\d+\.\d% between 05c0ffe and 06c0ffe/);
    const unknown = await dyno("analysis", "trend", "nope");
    expect(unknown.code).toBe(EXIT.usage);
    expect((await dyno("analysis", "trend")).code).toBe(EXIT.usage);
  });
});

describe("dyno analysis bisect", () => {
  it("prints what CS-325 needs and exits 3, naming CS-325", async () => {
    const { code, body } = await json("analysis", "bisect");
    expect(code).toBe(EXIT["not-built"]);
    expect(body).toMatchObject({
      api_version: 1,
      command: "analysis bisect",
      ok: false,
      error: "not-built",
      item: "CS-325",
    });
    expect(body.needs.length).toBeGreaterThan(3);
    expect(body.message).toContain("CS-325");
    const text = await dyno("analysis", "bisect");
    expect(text.code).toBe(EXIT["not-built"]);
    expect(text.err).toMatch(/CS-325 will need:/);
  });
});

describe("--help and the table", () => {
  it("has --help for every command, in text and as JSON", async () => {
    for (const sub of ["compare", "trend", "bisect"]) {
      const text = await dyno("analysis", sub, "--help");
      expect(text.code).toBe(EXIT.ok);
      expect(text.out).toMatch(new RegExp(`dyno analysis ${sub}`));
      const { code, body } = await json("analysis", sub, "--help");
      expect(code).toBe(EXIT.ok);
      expect(body).toMatchObject({ ok: true, command: `analysis ${sub}` });
    }
    expect((await dyno("analysis", "compare", "--help")).out).toMatch(
      /precision, not accuracy/,
    );
    expect((await dyno("analysis", "bisect", "--help")).out).toMatch(/CS-325/);
  });

  it("lists compare and trend as built and bisect as planned for CS-325", async () => {
    const { body } = await json("capabilities");
    const by = new Map(body.commands.map((c: Json) => [c.command, c]));
    expect(by.get("analysis compare")).toMatchObject({ state: "built" });
    expect(by.get("analysis trend")).toMatchObject({ state: "built" });
    expect(by.get("analysis bisect")).toMatchObject({
      state: "planned",
      item: "CS-325",
    });
  });
});

describe("on the fake target", () => {
  async function fakeRun(tier: string) {
    await dyno("measure", "start", "suite", "--tier", tier, "--fake");
  }

  it("compares two fake runs and trends them, deterministically and without a store", async () => {
    await fakeRun("quick");
    await fakeRun("standard");
    for (const n of ["0001", "0002"]) {
      await dyno("measure", "status", `fake-${n}`, "--fake");
      await dyno("measure", "status", `fake-${n}`, "--fake");
    }
    const compare = await json(
      "analysis",
      "compare",
      "fake-run-0001",
      "fake-run-0002",
      "--fake",
    );
    expect(compare.code).toBe(EXIT.ok);
    expect(compare.body.device).toMatchObject({ alias: "fake" });
    expect(compare.body.metrics[0]).toMatchObject({ metric: "cpuP50" });
    expect(
      ["faster", "slower", "cant-tell"].includes(
        compare.body.metrics[0].verdict,
      ),
    ).toBe(true);
    const again = await json(
      "analysis",
      "compare",
      "fake-run-0001",
      "fake-run-0002",
      "--fake",
    );
    expect(again.body).toEqual(compare.body);
    const trend = await json("analysis", "trend", "cpuP50", "--fake");
    expect(trend.code).toBe(EXIT.ok);
    expect(trend.body.series[0]).toMatchObject({
      status: "too-few-runs",
      device: { alias: "fake" },
    });
    expect(trend.body.series[0].runs).toHaveLength(2);
  });
});
