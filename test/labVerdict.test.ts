// CS-983: every Lab parity suite gives a verdict: the design's absolute
// limits, no regression against the last accepted run on the same renderer
// class, and a failure for no rows, an error row or a lost device.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildRecord } from "../bench/suite/labBuild.mjs";
import { labSuites } from "../bench/suite/commands/lab.mjs";
import {
  DEVICE_LOST,
  PARITY_SPECS,
  PARITY_SUITES,
  classesWithBaselines,
  findBaseline,
  rendererClass,
  runVerdicts,
  suiteVerdict,
} from "../bench/suite/labVerdict.mjs";

const parityRow = (over: Record<string, unknown> = {}) => ({
  camera: "oblique",
  variant: "2.0 sRGB curves",
  metrics: { meanDeltaE: 0.44, p95DeltaE: 0.95, noticeable: 0.03 },
  flip: { mean: 0.02, median: 0.003, p95: 0.087 },
  ...over,
});

const selectionRow = (over: Record<string, unknown> = {}) => ({
  tileset: "Tileset",
  view: "close oblique",
  status: "ok (2.0 SSE 16.0)",
  legacy: 5,
  next: 5,
  jaccard: 1,
  ...over,
});

const apple = { vendor: "apple", architecture: "metal-3" };
const nvidia = { vendor: "nvidia", architecture: "lovelace" };

describe("the suites that have a verdict", () => {
  it("is every Lab suite whose page is under parity/", () => {
    const pages = Object.entries(labSuites({}))
      .filter(([, [path]]) => path.startsWith("/parity/"))
      .map(([name]) => name)
      .sort();
    expect([...PARITY_SUITES].sort()).toEqual(pages);
  });

  it("gives every suite a row key, limits and regression rules", () => {
    for (const spec of Object.values(PARITY_SPECS) as {
      key: unknown;
      limits: unknown[];
      regress: unknown[];
    }[]) {
      expect(typeof spec.key).toBe("function");
      expect(Array.isArray(spec.limits)).toBe(true);
      expect(Array.isArray(spec.regress)).toBe(true);
    }
  });
});

describe("a suite that checked nothing never passes", () => {
  it("fails with no rows, and with something that isn't rows", () => {
    for (const rows of [[], undefined, { error: "boom" }]) {
      const v = suiteVerdict("selection", rows);
      expect(v.pass).toBe(false);
      expect(v.reasons.join(" ")).toMatch(/no rows/);
    }
  });

  it("fails when every row was skipped", () => {
    const v = suiteVerdict("customShader", [
      { case: "a", expected: "", compiled: "", flipMean: 0, pass: "skipped" },
    ]);
    expect(v.pass).toBe(false);
    expect(v.reasons.join(" ")).toMatch(/skipped/);
  });

  it("fails with the reason when the suite threw or lost its device", () => {
    const v = suiteVerdict("parity", [parityRow()], {
      problem: "the GPU device was lost while it ran",
    });
    expect(v.pass).toBe(false);
    expect(v.reasons).toEqual(["the GPU device was lost while it ran"]);
  });

  it("recognizes what a page logs when its device is lost", () => {
    expect(DEVICE_LOST.test("WebGPU device was lost: reason unknown")).toBe(
      true,
    );
    expect(DEVICE_LOST.test("Device lost")).toBe(true);
    expect(DEVICE_LOST.test("HTTP 404 /favicon.png")).toBe(false);
  });
});

describe("an error row fails the suite", () => {
  it("fails on an error status, on a FAIL status and on the page's own false", () => {
    const rows = [
      selectionRow(),
      selectionRow({
        view: "far",
        status: "error: tileset 404",
        jaccard: undefined,
      }),
      selectionRow({ view: "street", status: "FAIL: imagery level 3" }),
    ];
    const v = suiteVerdict("selection", rows);
    expect(v.pass).toBe(false);
    expect(v.verdicts.map((r) => r.pass)).toEqual([true, false, false]);
    expect(v.verdicts[1]!.reasons[0]).toMatch(/error: tileset 404/);

    const own = suiteVerdict("strokes", [
      { scene: "a", measured: "ok", pass: true },
      { scene: "b", measured: "bad", pass: false },
    ]);
    expect(own.verdicts.map((r) => r.pass)).toEqual([true, false]);
    expect(own.pass).toBe(false);
  });

  it("lets a skipped row stand beside rows that ran", () => {
    const v = suiteVerdict("customShader", [
      { case: "a", expected: "", compiled: "", flipMean: 0, pass: true },
      { case: "b", expected: "", compiled: "", flipMean: 0, pass: "skipped" },
    ]);
    expect(v.pass).toBe(true);
    expect(v.skipped).toBe(1);
  });
});

describe("the design's absolute limits (docs/design/parity.md)", () => {
  it("passes FLIP at the limits and fails it past them, naming the limit", () => {
    expect(
      suiteVerdict("parity", [parityRow({ flip: { mean: 0.05, p95: 0.2 } })])
        .pass,
    ).toBe(true);
    const v = suiteVerdict("parity", [
      parityRow({ flip: { mean: 0.0501, p95: 0.1 } }),
    ]);
    expect(v.pass).toBe(false);
    expect(v.verdicts[0]!.reasons[0]).toMatch(
      /flip\.mean 0\.0501 is over 0\.05/,
    );
    expect(v.verdicts[0]!.reasons[0]).toMatch(/parity\.md, L2/);
    const p95 = suiteVerdict("parity", [
      parityRow({ flip: { mean: 0.01, p95: 0.21 } }),
    ]);
    expect(p95.verdicts[0]!.reasons[0]).toMatch(/flip\.p95/);
  });

  it("fails selection under 99% Jaccard, and a value that wasn't measured", () => {
    expect(
      suiteVerdict("selection", [selectionRow({ jaccard: 0.99 })]).pass,
    ).toBe(true);
    const low = suiteVerdict("selection", [selectionRow({ jaccard: 0.98 })]);
    expect(low.verdicts[0]!.reasons[0]).toMatch(/jaccard 0\.98 is under 0\.99/);
    const missing = suiteVerdict("selection", [
      selectionRow({ jaccard: undefined }),
    ]);
    expect(missing.pass).toBe(false);
    expect(missing.verdicts[0]!.reasons[0]).toMatch(/was not measured/);
  });

  it("judges translucent models against their own reference, not 1.x's", () => {
    const row = {
      mode: "lit",
      model: "Glass",
      status: "ok (translucent: 1.x's OIT isn't the reference, plan r9)",
      flipGamma: 0.3,
      flipGammaP95: 0.6,
    };
    expect(suiteVerdict("models", [row]).pass).toBe(true);
    expect(suiteVerdict("models", [{ ...row, status: "ok" }]).pass).toBe(false);
  });

  it("holds every ray id and pick to its agreement", () => {
    // The page returns an object, not an array of rows.
    const rows = [
      { check: "interior", pixels: 100, passed: 100, note: "" },
      { check: "edge", pixels: 10, passed: 9, note: "" },
    ];
    const result = (over: Record<string, unknown> = {}) => ({
      pass: true,
      pixels: 110,
      rows,
      failures: [],
      cracks: [],
      slots: 3,
      ...over,
    });
    const v = suiteVerdict("rayIds", result());
    expect(v.rows).toBe(2);
    expect(v.verdicts.map((r) => r.pass)).toEqual([true, false]);
    expect(v.verdicts[1]!.reasons[0]).toMatch(/9 of 10 sampled pixels agree/);
    expect(
      suiteVerdict(
        "rayIds",
        result({
          rows: [{ check: "interior", pixels: 0, passed: 0, note: "" }],
        }),
      ).pass,
    ).toBe(false);
    // The old code read an array: this object gave "returned no rows".
    expect(v.reasons.join()).not.toMatch(/returned no rows/);
  });

  it("fails a suite whose page says pass: false, whatever its rows say", () => {
    const rows = [{ check: "interior", pixels: 4, passed: 4, note: "" }];
    const v = suiteVerdict("rayIds", { pass: false, pixels: 4, rows });
    expect(v.pass).toBe(false);
    expect(v.reasons[0]).toMatch(/page's own check of the suite failed/);
    expect(suiteVerdict("rayIds", { pass: true, pixels: 4, rows }).pass).toBe(
      true,
    );
  });

  it("reads pickWindow rows by their draw kind, and honors the page's pass", () => {
    const row = (kind: string, passed: number) => ({
      kind,
      pixels: 225,
      passed,
      named: 144,
      note: "the window names what the target names",
    });
    const result = (rows: object[], pass = true) => ({
      pass,
      pixels: 450,
      rows,
      failures: [],
    });
    const good = [row("opaque quad", 225), row("lines", 225)];
    const ok = suiteVerdict("pickWindow", result(good));
    expect(ok.pass).toBe(true);
    expect(ok.rows).toBe(2);
    const bad = suiteVerdict(
      "pickWindow",
      result([row("opaque quad", 225), row("lines", 220)], false),
    );
    expect(bad.pass).toBe(false);
    expect(bad.verdicts.map((r) => r.pass)).toEqual([true, false]);
    expect(bad.verdicts[1]!.reasons.join()).toMatch(
      /220 of 225 sampled pixels agree/,
    );
    expect(suiteVerdict("pickWindow", result(good, false)).pass).toBe(false);
    expect(suiteVerdict("pickWindow", result([])).pass).toBe(false);
  });

  it("reads translucency rows by their scene", () => {
    const row = { scene: "stack", flipMean: 0.004, flipP95: 0.04, orderMax: 0 };
    const v = suiteVerdict("translucency", [row]);
    expect(v.verdicts[0]!.key).toBe("stack");
  });

  it("holds the budgeted policy to no worse than stepwise at the same request cap", () => {
    const row = (policy: string, over: Record<string, unknown> = {}) => ({
      scenario: "jump in",
      policy,
      status: "ok",
      requests: 300,
      megabytes: 400,
      settleMs: 4000,
      flipAverage: 0.26,
      ...over,
    });
    const stepwise = row("Stepwise (1.x, 18 requests)");
    expect(
      suiteVerdict("lod", [
        stepwise,
        row("Budgeted, 18 requests", { requests: 214, megabytes: 269 }),
      ]).pass,
    ).toBe(true);
    const worse = suiteVerdict("lod", [
      stepwise,
      row("Budgeted, 18 requests", { megabytes: 500 }),
    ]);
    expect(worse.pass).toBe(false);
    expect(worse.verdicts[1]!.reasons[0]).toMatch(
      /megabytes 500 is worse than Stepwise's 400/,
    );
  });

  it("allows a request's slack when Stepwise needs none", () => {
    const row = (policy: string, over: Record<string, unknown> = {}) => ({
      scenario: "already loaded",
      policy,
      status: "ok",
      requests: 0,
      megabytes: 0,
      settleMs: 0,
      flipAverage: 0,
      ...over,
    });
    const stepwise = row("Stepwise (1.x, 18 requests)");
    const within = row("Budgeted, 18 requests", {
      requests: 1,
      megabytes: 0.04,
      settleMs: 90,
      flipAverage: 0.005,
    });
    expect(suiteVerdict("lod", [stepwise, within]).pass).toBe(true);
    const over = suiteVerdict("lod", [
      stepwise,
      row("Budgeted, 18 requests", { requests: 2 }),
    ]);
    expect(over.pass).toBe(false);
    expect(over.verdicts[1]!.reasons[0]).toMatch(/requests 2 is worse/);
  });
});

describe("no regression against the last accepted run", () => {
  const baseline = (rows: unknown[]) => ({ file: "old.json", rows });

  it("passes a row within the tolerance and fails one beyond it, naming both values", () => {
    const old = baseline([parityRow({ flip: { mean: 0.02, p95: 0.08 } })]);
    const near = suiteVerdict(
      "parity",
      [parityRow({ flip: { mean: 0.0249, p95: 0.08 } })],
      { baseline: old },
    );
    expect(near.pass).toBe(true);
    const far = suiteVerdict(
      "parity",
      [parityRow({ flip: { mean: 0.026, p95: 0.08 } })],
      { baseline: old },
    );
    expect(far.pass).toBe(false);
    expect(far.verdicts[0]!.reasons[0]).toMatch(
      /flip\.mean 0\.026 is worse than the last accepted run's 0\.02 by more than 0\.005/,
    );
    expect(far.baseline?.file).toBe("old.json");
  });

  it("reads an improvement as no regression, in either direction", () => {
    const old = baseline([selectionRow({ jaccard: 0.995 })]);
    expect(
      suiteVerdict("selection", [selectionRow({ jaccard: 1 })], {
        baseline: old,
      }).pass,
    ).toBe(true);
    const worse = suiteVerdict(
      "selection",
      [selectionRow({ jaccard: 0.991 })],
      { baseline: old },
    );
    expect(worse.pass).toBe(true);
    const old2 = baseline([selectionRow({ jaccard: 1 })]);
    const drop = suiteVerdict("selection", [selectionRow({ jaccard: 0.99 })], {
      baseline: old2,
    });
    expect(drop.pass).toBe(false);
    expect(drop.verdicts[0]!.reasons[0]).toMatch(/jaccard 0\.99 is worse/);
  });

  it("uses a relative tolerance where the suite says so", () => {
    const row = (megabytes: number) => ({
      scenario: "s",
      policy: "Budgeted, 4 requests",
      status: "ok",
      megabytes,
    });
    const old = baseline([row(100)]);
    expect(suiteVerdict("lod", [row(109)], { baseline: old }).pass).toBe(true);
    expect(suiteVerdict("lod", [row(111)], { baseline: old }).pass).toBe(false);
  });

  it("matches rows by their key, and leaves a new row to the absolute limits", () => {
    const old = baseline([
      parityRow({ camera: "other", flip: { mean: 0.001, p95: 0.01 } }),
    ]);
    expect(
      suiteVerdict(
        "parity",
        [
          parityRow({ camera: "other", flip: { mean: 0.001, p95: 0.01 } }),
          parityRow({ flip: { mean: 0.04, p95: 0.1 } }),
        ],
        { baseline: old },
      ).pass,
    ).toBe(true);
  });

  it("fails a baseline row that is missing from the run, naming it", () => {
    const old = baseline([
      selectionRow({ view: "close oblique" }),
      selectionRow({ view: "far" }),
    ]);
    const v = suiteVerdict("selection", [selectionRow({ view: "far" })], {
      baseline: old,
    });
    expect(v.pass).toBe(false);
    expect(v.reasons[0]).toMatch(/"Tileset \| close oblique".*missing now/);
    expect(
      suiteVerdict(
        "selection",
        [
          selectionRow({ view: "far" }),
          selectionRow({ view: "close oblique" }),
        ],
        { baseline: old },
      ).pass,
    ).toBe(true);
  });

  it("compares heights, which the design gives no limit, with the last run alone", () => {
    const row = (max: number) => ({
      view: "v",
      status: "ok",
      sampleHeight: {
        both: 9,
        onlyLegacy: 0,
        onlyNext: 0,
        max,
        mean: 0,
        over1cm: 0,
      },
    });
    expect(suiteVerdict("heights", [row(0.5)]).pass).toBe(true);
    expect(
      suiteVerdict("heights", [row(0.5)], { baseline: baseline([row(0.0001)]) })
        .pass,
    ).toBe(false);
  });
});

describe("the last accepted run", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lab-verdict-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const write = (
    name: string,
    adapter: { vendor: string; architecture: string },
    rows: unknown[],
    pass: boolean | undefined,
    build: Record<string, unknown> = {},
  ) =>
    writeFileSync(
      join(dir, name),
      JSON.stringify({
        date: name,
        build: {
          commit: `sha-${name}`,
          dirty: false,
          ...build,
          renderer: { class: rendererClass(adapter) },
        },
        ...(pass === undefined ? {} : { verdicts: { selection: { pass } } }),
        results: { selection: rows },
      }),
    );

  it("is the newest passing run on the same renderer class", () => {
    write("2026-01-01.json", apple, [selectionRow({ jaccard: 1 })], true);
    write("2026-01-02.json", apple, [selectionRow({ jaccard: 0.5 })], false);
    write("2026-01-03.json", nvidia, [selectionRow({ jaccard: 0.995 })], true);
    write("2026-01-04.json", apple, [selectionRow()], undefined);
    writeFileSync(join(dir, "2026-01-05.json"), "{ not json");
    const found = findBaseline(dir, "selection", rendererClass(apple));
    expect(found?.file).toBe("2026-01-01.json");
    expect(found?.commit).toBe("sha-2026-01-01.json");
    expect(findBaseline(dir, "selection", "intel/gen12")).toBeNull();
    expect(findBaseline(dir, "globe", rendererClass(apple))).toBeNull();
    expect(
      findBaseline(join(dir, "none"), "selection", rendererClass(apple)),
    ).toBeNull();
    expect(
      findBaseline(dir, "selection", rendererClass(apple), {
        exclude: ["2026-01-01.json"],
      }),
    ).toBeNull();
  });

  it("skips dirty runs and runs with no commit, and says which it used", () => {
    write("a.json", apple, [selectionRow()], true);
    write("b.json", apple, [selectionRow()], true, { dirty: true });
    write("c.json", apple, [selectionRow()], true, { dirty: null });
    write("d.json", apple, [selectionRow()], true, { commit: null });
    write("e.json", apple, [selectionRow()], true, { commit: "" });
    const found = findBaseline(dir, "selection", rendererClass(apple));
    expect(found).toMatchObject({ file: "a.json", dirty: false });
    const out = runVerdicts(
      { selection: [selectionRow()] },
      { adapter: apple, dir },
    );
    expect(out.lines[0]).toMatch(
      /against a\.json \(commit sha-a\.json, dirty false\)/,
    );
  });

  it("reads a baseline's rows from an object result, as rayIds returns", () => {
    const rows = [{ check: "interior", pixels: 4, passed: 4, note: "" }];
    writeFileSync(
      join(dir, "r.json"),
      JSON.stringify({
        build: {
          commit: "x1",
          dirty: false,
          renderer: { class: "apple/metal-3" },
        },
        verdicts: { rayIds: { pass: true } },
        results: { rayIds: { pass: true, pixels: 4, rows } },
      }),
    );
    expect(findBaseline(dir, "rayIds", "apple/metal-3")?.rows).toEqual(rows);
  });

  it("fails every suite on an empty or unknown renderer class", () => {
    for (const adapter of [null, { vendor: "", architecture: "metal-3" }]) {
      const out = runVerdicts(
        { selection: [selectionRow()] },
        { adapter, dir },
      );
      expect(out.exitCode).toBe(1);
      expect(out.lines.join("\n")).toMatch(
        /renderer class "[^"]*unknown[^"]*"/,
      );
    }
  });

  it("names the nearest class that has an accepted run", () => {
    write("n.json", nvidia, [selectionRow()], true);
    write(
      "m.json",
      { vendor: "apple", architecture: "metal-4" },
      [selectionRow()],
      true,
    );
    expect(classesWithBaselines(dir, "selection", "apple/metal-3")).toEqual([
      "apple/metal-4",
      "nvidia/lovelace",
    ]);
    const out = runVerdicts(
      { selection: [selectionRow()] },
      { adapter: apple, dir },
    );
    expect(out.lines[0]).toMatch(
      /nearest class with an accepted run is apple\/metal-4/,
    );
  });

  it("never lets a result from another renderer class set the baseline", () => {
    write("a.json", nvidia, [selectionRow({ jaccard: 1 })], true);
    const out = runVerdicts(
      { selection: [selectionRow({ jaccard: 0.99 })] },
      { adapter: apple, dir },
    );
    expect(out.exitCode).toBe(0);
    expect(out.verdicts.selection!.baseline).toBeNull();
    expect(out.lines[0]).toMatch(
      /no accepted run on apple\/metal-3 to compare, absolute limits only/,
    );
  });

  it("a planted regression fails the suite and the run's exit code", () => {
    write("good.json", apple, [selectionRow({ jaccard: 1 })], true);
    const clean = runVerdicts(
      { selection: [selectionRow({ jaccard: 1 })] },
      { adapter: apple, dir },
    );
    expect(clean.exitCode).toBe(0);
    expect(clean.lines[0]).toBe(
      "selection: pass (1 of 1 rows pass; against good.json (commit sha-good.j, dirty false))",
    );

    const planted = runVerdicts(
      { selection: [selectionRow({ jaccard: 0.992 })] },
      { adapter: apple, dir },
    );
    expect(planted.exitCode).toBe(1);
    expect(planted.verdicts.selection!.pass).toBe(false);
    expect(planted.lines.join("\n")).toMatch(
      /FAIL selection Tileset \| close oblique: jaccard 0\.992 is worse than the last accepted run's 1/,
    );
  });

  it("fails the run for an error row, no rows and a lost device, and names the suite", () => {
    const out = runVerdicts(
      {
        selection: [],
        parity: [parityRow()],
        globe: { error: "boom" },
        tracks: [{ case: "a", measured: "x", expected: "y", pass: true }],
      },
      {
        adapter: apple,
        dir,
        problems: {
          parity: "the GPU device was lost while it ran",
          globe: "threw: boom",
        },
      },
    );
    expect(out.exitCode).toBe(1);
    expect(Object.keys(out.verdicts).sort()).toEqual([
      "globe",
      "parity",
      "selection",
      "tracks",
    ]);
    expect(out.verdicts.tracks!.pass).toBe(true);
    expect(out.lines.filter((l) => l.startsWith("  FAIL")).join("\n")).toMatch(
      /selection: returned no rows/,
    );
    expect(out.lines.join("\n")).toMatch(
      /FAIL parity: the GPU device was lost/,
    );
  });

  it("leaves suites that aren't parity suites, and a run of none, alone", () => {
    const out = runVerdicts({ precision: [{ x: 1 }] }, { adapter: apple, dir });
    expect(out).toEqual({ exitCode: 0, lines: [], verdicts: {} });
  });
});

describe("the build a result file records", () => {
  const git =
    (answers: Record<string, string>) => (_root: string, args: string[]) => {
      const out = answers[args[0]!];
      if (out === undefined) {
        throw new Error("no git");
      }
      return out;
    };

  it("records the commit, a dirty flag and the renderer", () => {
    const build = buildRecord(
      {
        source: "worktree",
        root: "/r",
        adapter: { ...apple, description: "M3" },
      },
      git({ "rev-parse": "abc123\n", status: " M file.ts\n" }),
    );
    expect(build).toEqual({
      commit: "abc123",
      dirty: true,
      source: "worktree",
      renderer: {
        vendor: "apple",
        architecture: "metal-3",
        description: "M3",
        class: "apple/metal-3",
      },
    });
    expect(
      buildRecord(
        { source: "worktree", root: "/r", adapter: apple },
        git({ "rev-parse": "abc", status: "" }),
      ).dirty,
    ).toBe(false);
  });

  it("records a snapshot as clean at its commit", () => {
    expect(
      buildRecord({ source: "snapshot", sha: "f00d", adapter: nvidia }),
    ).toMatchObject({
      commit: "f00d",
      dirty: false,
      source: "snapshot",
    });
  });

  it("records nothing it doesn't know: a server it didn't start, a tree git can't read", () => {
    expect(buildRecord({ source: "url", adapter: apple })).toMatchObject({
      commit: null,
      dirty: null,
    });
    expect(
      buildRecord({ source: "worktree", root: "/r", adapter: apple }, git({})),
    ).toMatchObject({
      commit: null,
      dirty: null,
    });
    expect(buildRecord({ source: "url" }).renderer.class).toBe("unknown");
  });

  it("is a real worktree's commit in a repository", () => {
    const root = mkdtempSync(join(tmpdir(), "lab-build-"));
    try {
      mkdirSync(root, { recursive: true });
      const build = buildRecord({ source: "worktree", root, adapter: apple });
      // Not a repository (a temporary folder): never a guessed commit.
      expect(build.commit).toBeNull();
      expect(build.dirty).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
