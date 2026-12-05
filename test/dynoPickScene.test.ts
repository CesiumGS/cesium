// Dyno's pick instrument (CS-1922; docs/design/pick-query-service.md, "The
// measurement"): the two synthetic pick scenes' content, the pick plan and
// its `pickMs` statistics, the catalog's pick scenes, scenario and tier,
// `pickMs` through the report and the scorecard, and the `tune.pick.window`
// setting. The page's runner (bench/suite/suite.ts) needs a browser and a GPU:
// it runs through `dyno measure start suite --tier pick`.
import { describe, expect, it } from "vitest";
import {
  PICK_GENERATORS,
  isPickGenerator,
  makePickTileset,
  pickTilesetJson,
} from "../bench/suite/pickScene.ts";
import {
  hoverPoints,
  percentile,
  pickMetrics,
  pickPoints,
  type PickSample,
} from "../bench/suite/pickPlan.ts";
import {
  ENGINE_FORMATS,
  loadCatalog,
  sceneDatasets,
  unsupportedReason,
} from "../bench/suite/manifest.mjs";
import { metricRow, summarizeRun } from "../bench/suite/report.mjs";
import { scorecard } from "../bench/suite/scorecard.mjs";
import {
  applyTuneSettings,
  checkSetting,
  readTuneSettings,
  unappliedTuneSettings,
} from "../bench/suite/settings.mjs";
import { defaultScenes, scenesFor } from "../bench/suite/areas.mjs";
import { parseEngine } from "../bench/suite/engines.mjs";
import { splitGlb } from "../packages/core/src/io/glb.ts";
import type { Dataset, Scene, Scenario } from "../bench/suite/schema.ts";

const catalog = loadCatalog("");
const dataset = (id: string) =>
  (catalog.datasets as Dataset[]).find((d) => d.id === id)!;

describe("the pick scenes' content", () => {
  it("gives the same bytes for the same seed, and others for another", () => {
    const params = { features: 400, seed: 3 };
    const a = makePickTileset("pick-table", params);
    const b = makePickTileset("pick-table", params);
    expect(a.tiles.map((t) => [...t.glb])).toEqual(
      b.tiles.map((t) => [...t.glb]),
    );
    const other = makePickTileset("pick-table", { ...params, seed: 4 });
    expect(other.tiles.map((t) => [...t.glb])).not.toEqual(
      a.tiles.map((t) => [...t.glb]),
    );
    const city = { blocks: 8, spacing: 24, seed: 7 };
    expect(
      makePickTileset("pick-city", city).tiles.map((t) => [...t.glb]),
    ).toEqual(makePickTileset("pick-city", city).tiles.map((t) => [...t.glb]));
  });

  it("makes the catalog's large table: 60,000 features, each tile within its feature IDs", () => {
    const { params } = dataset("pick-table").source as {
      params: Record<string, number>;
    };
    const table = makePickTileset("pick-table", params);
    expect(table.features).toBe(60_000);
    expect(table.tiles).toHaveLength(16);
    for (const tile of table.tiles) {
      expect(tile.features).toBeLessThan(65_536);
    }
    expect(table.triangles).toBe(2 * 60_000);
  });

  it("makes the catalog's dense city: towers and podiums, a feature each", () => {
    const { params } = dataset("pick-city").source as {
      params: Record<string, number>;
    };
    const lots = params.blocks! ** 2;
    const city = makePickTileset("pick-city", params);
    // A tower on every lot, a podium under about half of them.
    expect(city.features).toBeGreaterThan(lots * 1.3);
    expect(city.features).toBeLessThan(lots * 1.7);
    expect(city.triangles).toBeGreaterThan(city.features * 8);
    for (const tile of city.tiles) {
      expect(tile.features).toBeLessThan(65_536);
    }
  });

  it("writes GLBs with a named feature table", () => {
    const made = makePickTileset("pick-city", { blocks: 8 });
    for (const tile of made.tiles) {
      const { json } = splitGlb(tile.glb);
      const primitive = json.meshes[0].primitives[0];
      expect(
        primitive.extensions.EXT_mesh_features.featureIds[0],
      ).toMatchObject({ featureCount: tile.features });
      const table = json.extensions.EXT_structural_metadata.propertyTables[0];
      expect(table.count).toBe(tile.features);
      expect(Object.keys(table.properties).sort()).toEqual(["kind", "name"]);
    }
  });

  it("writes a tileset: a content-less root over the leaf tiles, placed by the transform", () => {
    const made = makePickTileset("pick-table", { features: 400 });
    const transform = Array.from({ length: 16 }, (_, i) =>
      i % 5 === 0 ? 1 : 0,
    );
    const json = pickTilesetJson(
      made,
      (tile) => `blob:test/${tile.id}`,
      transform,
    ) as {
      geometricError: number;
      root: {
        transform: number[];
        content?: unknown;
        children: Array<{
          content: { uri: string };
          geometricError: number;
          boundingVolume: { box: number[] };
        }>;
      };
    };
    expect(json.root.transform).toEqual(transform);
    expect(json.root.content).toBeUndefined();
    expect(json.root.children).toHaveLength(made.tiles.length);
    expect(json.root.children.map((c) => c.content.uri)).toEqual(
      made.tiles.map((t) => `blob:test/${t.id}`),
    );
    for (const child of json.root.children) {
      expect(child.geometricError).toBe(0);
      expect(child.boundingVolume.box).toHaveLength(12);
    }
    expect(json.geometricError).toBeGreaterThan(0);
  });

  it("refuses counts a tile's feature IDs can't number", () => {
    expect(() => makePickTileset("pick-table", { features: 2 })).toThrow(
      /pick-table features/,
    );
    expect(() => makePickTileset("pick-city", { blocks: 1000 })).toThrow(
      /pick-city blocks/,
    );
  });

  it("names its generators", () => {
    expect(PICK_GENERATORS).toEqual(["pick-table", "pick-city"]);
    expect(isPickGenerator("pick-city")).toBe(true);
    expect(isPickGenerator("instanced-grid")).toBe(false);
  });
});

describe("the pick plan", () => {
  it("puts the same points in the middle of the view for the same size", () => {
    const points = pickPoints(30, 1280, 720);
    expect(points).toEqual(pickPoints(30, 1280, 720));
    expect(pickPoints(30, 1280, 720, 9)).not.toEqual(points);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(256);
      expect(x).toBeLessThanOrEqual(1024);
      expect(y).toBeGreaterThanOrEqual(144);
      expect(y).toBeLessThanOrEqual(576);
    }
  });

  it("moves a hover across the middle band from left to right", () => {
    const path = hoverPoints(60, 1280, 720);
    expect(path).toHaveLength(60);
    expect(path[0]![0]).toBe(256);
    expect(path.at(-1)![0]).toBe(1024);
    const xs = path.map((p) => p[0]);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    for (const [, y] of path) {
      expect(y).toBeGreaterThan(720 * 0.3);
      expect(y).toBeLessThan(720 * 0.7);
    }
  });

  it("reads percentiles by the suite's rank, with no interpolation", () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(values, 0.5)).toBe(11);
    expect(percentile(values, 0.95)).toBe(20);
    expect(percentile([7], 0.95)).toBe(7);
    expect(percentile([], 0.5)).toBeUndefined();
  });

  const sample = (ms: number, hit = true): PickSample => ({ ms, hit });

  it("makes pickMs over every sequence, and each sequence's own", () => {
    const metrics = pickMetrics({
      idle: [sample(4), sample(5), sample(6), sample(7)],
      rendering: [sample(2), sample(3)],
      hover: [sample(1, false), sample(30)],
    })!;
    expect(metrics.picks).toBe(8);
    expect(metrics.pickHits).toBe(7);
    // Sorted: 1 2 3 4 5 6 7 30.
    expect(metrics.pickMs).toBe(5);
    expect(metrics.pickMsP95).toBe(30);
    expect(metrics.dev).toEqual({
      "pickMs.idle": 6,
      "pickMsP95.idle": 7,
      "pickMs.rendering": 3,
      "pickMsP95.rendering": 3,
      "pickMs.hover": 30,
      "pickMsP95.hover": 30,
    });
  });

  it("makes nothing from no picks, and counts a view that hit nothing", () => {
    expect(pickMetrics({})).toBeUndefined();
    expect(pickMetrics({ idle: [] })).toBeUndefined();
    const empty = pickMetrics({ idle: [sample(3, false), sample(4, false)] })!;
    expect(empty.pickHits).toBe(0);
    expect(empty.picks).toBe(2);
  });
});

describe("the catalog's pick scenes", () => {
  const scenes = catalog.scenes as Scene[];
  const pickScenes = scenes.filter((s) => s.id.startsWith("pick-"));

  it("has a large feature table and a dense city, with no outside data", () => {
    expect(pickScenes.map((s) => s.id)).toEqual(["pick-table", "pick-city"]);
    for (const scene of pickScenes) {
      const datasets = sceneDatasets(catalog, scene);
      expect(datasets).toHaveLength(1);
      expect(datasets[0]!.source.kind).toBe("generator");
      expect(
        isPickGenerator(
          (datasets[0]!.source as { generator: string }).generator,
        ),
      ).toBe(true);
      // No terrain and no imagery: nothing to download, no token.
      expect(scene.globe).toBe("ellipsoid");
      expect(scene.imagery).toBeUndefined();
      expect(scene.areas).toEqual(["picking"]);
    }
  });

  it("draws on 2.0 only", () => {
    expect(ENGINE_FORMATS["2.0"]).toContain("synthetic-picks");
    expect(ENGINE_FORMATS["1.x"]).not.toContain("synthetic-picks");
    for (const scene of pickScenes) {
      expect(unsupportedReason(catalog, scene, "2.0")).toBeUndefined();
      expect(unsupportedReason(catalog, scene, "1.x")).toMatch(
        /does not draw synthetic-picks/,
      );
    }
  });

  it("has the pick scenario, and a tier that runs it on the two scenes", () => {
    const scenario = (catalog.scenarios as Scenario[]).find(
      (s) => s.id === "pick-orbit",
    )!;
    expect(scenario.picks).toEqual({ idle: 30, rendering: 30, hover: 60 });
    // The motion follows the picks, so its ticks carry none (gpuP50).
    expect(scenario.motionSeconds).toBeGreaterThan(0);
    const tier = (
      catalog.tiers as Array<{
        id: string;
        scenes?: string[];
        scenarios: string[];
      }>
    ).find((t) => t.id === "pick")!;
    expect(tier.scenes).toEqual(["pick-table", "pick-city"]);
    expect(tier.scenarios).toEqual(["pick-orbit"]);
  });

  it("leaves the other scenarios without picks", () => {
    for (const s of catalog.scenarios as Scenario[]) {
      if (s.id !== "pick-orbit") {
        expect(s.picks).toBeUndefined();
      }
    }
  });
});

/** A run's record, as the CLI writes it. */
const run = (
  config: string,
  rep: number,
  metrics: Record<string, unknown>,
) => ({
  scene: "pick-city",
  sceneTitle: "pick-city",
  group: "C",
  scenario: "pick-orbit",
  config,
  engine: "2.0",
  rep,
  motionSeconds: 15,
  validity: { verdict: "valid", reasons: [] },
  metrics: { status: "ok", ...metrics },
});

describe("pickMs through the report and the scorecard", () => {
  const arm = (config: string, pick: number, gpu: number) =>
    [0, 1, 2].map((rep) =>
      run(config, rep, {
        gpuP50: gpu + rep * 0.01,
        gpuTimer: 3,
        cpuP50: 1,
        settleMs: 5000,
        pickMs: pick + rep * 0.1,
        pickMsP95: pick * 2 + rep * 0.1,
        picks: 120,
        pickHits: 118,
        dev: {
          "pickMs.idle": pick + 1,
          "pickMsP95.idle": pick * 2 + 1,
          "pickMs.hover": pick,
        },
      }),
    );
  interface Card {
    verdict: string;
    primary: { moved: string };
    guardrails: Array<{ key: string; broken: string[] }>;
  }
  const cardOf = (value: unknown) => value as Card;
  const results = (runs: unknown[], plan?: object) => ({
    date: "2026-12-05T00:00:00.000Z",
    commit: "abc",
    baseline: "2.0",
    candidate: "2.0+tune.pick.window=true",
    ...(plan ? { plan } : {}),
    runs,
  });
  const runs = [
    ...arm("2.0", 8, 4),
    ...arm("2.0+tune.pick.window=true", 16, 3),
  ];

  it("labels the metrics and the sequences' development metrics", () => {
    expect(metricRow("pickMs")?.[1]).toBe("pick, request to answer p50");
    expect(metricRow("pickMsP95")?.[1]).toBe("pick, request to answer p95");
    expect(metricRow("pickMs.idle")?.[1]).toBe("pick time, p50, idle");
    expect(metricRow("pickMsP95.hover")?.[1]).toBe("pick time, p95, hover");
  });

  it("summarizes pickMs and each sequence as the cell's metrics", () => {
    const summary = summarizeRun(results(runs)) as {
      scenes: Array<{
        config: string;
        metrics: Record<string, { median: number; values: number[] }>;
      }>;
    };
    const b = summary.scenes.find((c) => c.config === "2.0")!;
    expect(b.metrics.pickMs?.values).toHaveLength(3);
    expect(b.metrics.pickMs?.median).toBeCloseTo(8.1, 5);
    expect(b.metrics.pickMsP95?.median).toBeCloseTo(16.1, 5);
    expect(b.metrics.picks?.median).toBe(120);
    expect(b.metrics["pickMs.idle"]?.median).toBe(9);
    expect(b.metrics["pickMsP95.idle"]?.median).toBe(17);
  });

  it("breaks the pickMs guardrail when a candidate's picks take longer", () => {
    const card = cardOf(
      scorecard(
        results(runs, {
          primary: "gpuP50",
          guardrails: ["pickMs", "pickMsP95", "cpuP50", "settleMs"],
          tolerance: 0.1,
          hypothesis:
            "Without the always-on ID target, GPU time per tick falls.",
        }),
      ),
    );
    // The primary moved: GPU time fell by a quarter.
    expect(card.primary.moved).toBe("improved");
    const broken = (key: string) =>
      card.guardrails.find((g) => g.key === key)?.broken;
    expect(broken("pickMs")).toEqual(["pick-city · pick-orbit"]);
    expect(broken("pickMsP95")).toEqual(["pick-city · pick-orbit"]);
    // Equal CPU and settle time hold.
    expect(broken("cpuP50")).toEqual([]);
    // Two guardrails broken in a scene is two broken cells.
    expect(card.verdict).toBe("fail");
  });

  it("holds the guardrail when picks take no longer", () => {
    const same = [
      ...arm("2.0", 8, 4),
      ...arm("2.0+tune.pick.window=true", 8, 3),
    ];
    const card = cardOf(
      scorecard(
        results(same, {
          primary: "gpuP50",
          guardrails: ["pickMs", "pickMsP95"],
          tolerance: 0.1,
        }),
      ),
    );
    expect(card.guardrails.every((g) => g.broken.length === 0)).toBe(true);
    expect(card.verdict).toBe("pass");
  });
});

describe("tune.pick.window (CS-1922; the switch is CS-1919's)", () => {
  it("is a bench run's boolean setting, for 2.0", () => {
    expect(
      checkSetting("tune.pick.window", "true", { engine: "2.0", kind: "bench" })
        .value,
    ).toBe(true);
    expect(() => checkSetting("tune.pick.window", "yes")).toThrow(
      /true or false/,
    );
    expect(() =>
      checkSetting("tune.pick.window", "true", { kind: "example" }),
    ).toThrow(/example run doesn't take tune.pick.window/);
    expect(() =>
      checkSetting("tune.pick.window", "true", { engine: "1.x" }),
    ).toThrow(/doesn't apply to 1.x/);
  });

  it("puts a variant under the configuration's tune", () => {
    const { variants } = parseEngine("2.0+tune.pick.window=true");
    expect(variants).toContain("tune.pick.window=true");
  });

  it("is read when the engine is made, apart from the view's knobs", () => {
    const tune = { pick: { window: true } };
    const target = { pick: { window: undefined as boolean | undefined } };
    // After the view is made, nothing of the pick switch is set again.
    expect(applyTuneSettings(target, tune, "view")).toEqual([]);
    expect(target.pick.window).toBeUndefined();
    expect(applyTuneSettings(target, tune, "create")).toEqual([
      "tune.pick.window",
    ]);
    expect(target.pick.window).toBe(true);
    // The caster phase sets the same read-at-creation settings.
    target.pick.window = undefined;
    expect(applyTuneSettings(target, tune, "caster")).toEqual([
      "tune.pick.window",
    ]);
  });

  it("is read back for a bench run, and the run is checked against it", () => {
    const target = { pick: { window: true as boolean | undefined } };
    expect(readTuneSettings(target, "bench")).toEqual({
      "tune.pick.window": true,
    });
    // An example's target has no pick switch: its read leaves it out.
    expect(
      readTuneSettings(
        {
          shadow: {
            normalOffsetTexels: 2,
            offsetNormal: "geometric",
            skirtCasters: true,
          },
          caster: { depthBias: -2, slopeBias: -1.5 },
        },
        "example",
      ),
    ).not.toHaveProperty("tune.pick.window");
    expect(
      unappliedTuneSettings(
        { pick: { window: true } },
        { "tune.pick.window": true },
      ),
    ).toEqual([]);
    expect(unappliedTuneSettings({ pick: { window: true } }, {})).toEqual([
      "tune.pick.window: asked true, the page has nothing",
    ]);
  });

  it("leaves the arm A default alone", () => {
    const target = { pick: { window: undefined as boolean | undefined } };
    expect(applyTuneSettings(target, {}, "create")).toEqual([]);
    expect(target.pick.window).toBeUndefined();
  });

  it("is applied by the page before the engine is made, and recorded after the scene settles", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(
      new URL("../bench/suite/suite.ts", import.meta.url),
      "utf8",
    );
    const applied = source.indexOf(
      'applyTuneSettings(this.tune, config.tune, "create")',
    );
    const created = source.indexOf("this.engine = await Engine.create(");
    expect(applied).toBeGreaterThan(0);
    expect(applied).toBeLessThan(created);
    expect(source).toContain("metrics.tune = tune;");
    // Before the motion, so its ticks carry no pick.
    expect(source.indexOf("await measurePicks(")).toBeLessThan(
      source.indexOf("// Motion: the camera script"),
    );
  });
});

describe("the default scene sets (CS-1922: the pick scenes stay out of them)", () => {
  const DEFAULT = [
    "terrain-rainier",
    "osm-philadelphia",
    "flight-philadelphia-tokyo",
    "google-manhattan",
    "nyc-buildings",
    "melbourne",
    "bim-design-model",
    "aec-design-site",
    "japan-tokyo",
    "aerometrex-sf",
    "montreal-point-cloud",
    "campus-splats",
    "vector-3d-tiles",
    "global-rivers",
    "google-osm-manhattan",
    "milk-truck-fleet",
  ];
  const tiers = catalog.tiers as Array<{ id: string; allScenes?: boolean }>;
  const ids = (list: Array<{ id: string }>) => list.map((s) => s.id);

  it("pins the default set and every tier's scenes: a new scene fails here", () => {
    expect(ids(defaultScenes(catalog, undefined, undefined))).toEqual(DEFAULT);
    for (const id of ["quick", "standard", "full"]) {
      const tier = tiers.find((t) => t.id === id)!;
      expect(ids(defaultScenes(catalog, tier, undefined))).toEqual(DEFAULT);
    }
  });

  it("keeps the pick scenes out of the default set, the other tiers and the picking area's scenes", () => {
    const only = (catalog.scenes as Scene[]).filter(
      (s) => (s as Scene & { tierOnly?: string }).tierOnly === "pick",
    );
    expect(ids(only)).toEqual(["pick-table", "pick-city"]);
    for (const tier of [undefined, ...tiers.filter((t) => t.id !== "pick")]) {
      expect(ids(defaultScenes(catalog, tier, undefined))).not.toContain(
        "pick-city",
      );
      // A tier that takes every scene ignores the areas.
      expect(ids(defaultScenes(catalog, tier, ["picking"]))).toEqual(
        tier?.allScenes ? DEFAULT : [],
      );
    }
    // Chosen by area, they still exist; only the run leaves them out.
    expect(ids(scenesFor(catalog, ["picking"]))).toEqual([
      "pick-table",
      "pick-city",
    ]);
  });
});
