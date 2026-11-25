// CS-365: a query answered from tiles drawn under the memory limit's raise
// of the screen-space error threshold says what the raise added to its
// error (RayAnswer.accuracy.limited), as answers carry other uncertainty
// (the engine-profiles plan's question 5). The engine runs on the fake
// device of test/fakeGpu.ts, its frame loop on a requestAnimationFrame
// queue flushed by hand (as test/queriesEngine.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TerrainSource,
  type TerrainLoader,
} from "../packages/core/src/globe/TerrainSource.ts";
import { Globe } from "../packages/core/src/globe/Globe.ts";
import { GlobeBudgetedSelection } from "../packages/core/src/globe/GlobeBudgeted.ts";
import { GlobeStepwiseSelection } from "../packages/core/src/globe/GlobeStepwise.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import {
  untestedSpans,
  type DrawnCrossing,
} from "../packages/core/src/query/drawBackend.ts";
import {
  castTilesetRays,
  type RayTile,
} from "../packages/core/src/query/geometryBackend.ts";
import {
  combineRayAnswers,
  type RayAnswer,
  type RayQuery,
} from "../packages/core/src/query/queries.ts";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { SelectionView } from "../packages/core/src/streaming/Stepwise.ts";
import { Tile } from "../packages/core/src/streaming/Tile.ts";
import {
  RaiseTally,
  raised,
  raisedDraw,
  type RaiseTile,
  type SelectionThresholds,
} from "../packages/core/src/streaming/thresholdRaise.ts";
import {
  obb,
  sphereFromObb,
  type TileVolume,
} from "../packages/core/src/streaming/volumes.ts";
import { terrainLineOfSight } from "../packages/measure/src/terrainLineOfSight.ts";
import { fakeEngine } from "./fakeGpu.ts";
import { at, contains, gridTile } from "./terrainRayFixtures.ts";

const R = 6_378_137;

const raisedTo = (raised: number): SelectionThresholds => ({
  maximumScreenSpaceError: 16,
  memoryAdjustedScreenSpaceError: raised,
});

function tileAt(
  sse: number | undefined,
  options: {
    selection?: SelectionThresholds;
    children?: number;
    geometricError?: number;
  } = {},
): RaiseTile {
  return {
    views: sse === undefined ? [] : [{ sse }],
    children: Array.from({ length: options.children ?? 4 }),
    geometricError: options.geometricError ?? 12,
    // The thresholds view 0's selection pass used.
    tileset: {
      state: { selectedThresholds: [options.selection ?? raisedTo(24)] },
    },
  };
}

describe("RaiseTally: what the memory limit's raise added", () => {
  it("counts a raise of 2% a step, not the rounding a relax leaves", () => {
    expect(raised(raisedTo(16 * 1.02))).toBe(true);
    expect(raised(raisedTo(16.000000000000004))).toBe(false);
    expect(raised(raisedTo(16))).toBe(false);
  });

  it("says nothing when no raise is in force", () => {
    const tally = new RaiseTally();
    tally.add(raisedDraw(tileAt(20, { selection: raisedTo(16) }), 0b1));
    expect(tally.limited()).toBeUndefined();
  });

  it("bounds the added error by the geometric error of content drawn above the configured threshold", () => {
    const tally = new RaiseTally();
    tally.add(raisedDraw(tileAt(20, { geometricError: 12 }), 0b1));
    tally.add(raisedDraw(tileAt(10, { geometricError: 40 }), 0b1));
    const limited = tally.limited()!;
    // The 40 m tile was drawn within the configured 16 px: not the raise's.
    expect(limited.meters).toBe(12);
    expect(limited.note).toMatch(/from 16 px to 24 px/);
    expect(limited.note).toMatch(/drawn at up to 20 px/);
    expect(limited.note).toMatch(/up to 12 m/);
  });

  it("adds no error for content within the configured threshold, or with nothing finer", () => {
    const within = new RaiseTally();
    within.add(raisedDraw(tileAt(15), 0b1));
    expect(within.limited()).toMatchObject({
      meters: 0,
      note: expect.stringMatching(/within the configured threshold/),
    });
    const leaf = new RaiseTally();
    leaf.add(raisedDraw(tileAt(20, { children: 0 }), 0b1));
    expect(leaf.limited()).toMatchObject({
      meters: 0,
      note: expect.stringMatching(/nothing finer/),
    });
  });

  it("can't tell when a view kept no record of the tile's screen-space error", () => {
    const tally = new RaiseTally();
    tally.add(raisedDraw(tileAt(20), 0b1));
    tally.add(raisedDraw(tileAt(undefined), 0b1));
    const limited = tally.limited()!;
    expect(limited.meters).toBeUndefined();
    expect(limited.note).toMatch(/can't tell/);
  });

  it("can't tell when no pass recorded the thresholds, or a view never wrote the tile's screen-space error", () => {
    const unrecorded = new RaiseTally();
    unrecorded.add(
      raisedDraw(
        { ...tileAt(20), tileset: { state: { selectedThresholds: [] } } },
        0b1,
      ),
    );
    expect(unrecorded.limited()).toMatchObject({
      note: expect.stringMatching(/can't tell/),
    });
    expect(unrecorded.limited()!.meters).toBeUndefined();
    // A real tile's view state that no selection pass has written.
    const tile = new Tile(
      undefined,
      {
        geometricError: 12,
        boundingVolume: { sphere: [0, 0, 0, 10] },
        children: [
          { geometricError: 0, boundingVolume: { sphere: [0, 0, 0, 10] } },
        ],
      },
      "https://tiles.test/",
      m4.mat4(),
      "REPLACE",
      {
        warnings: new Set(),
        state: { selectedThresholds: [raisedTo(24)] },
      },
    );
    tile.viewState(0);
    const unwritten = new RaiseTally();
    unwritten.add(raisedDraw(tile, 0b1));
    expect(unwritten.limited()!.meters).toBeUndefined();
    expect(unwritten.limited()!.note).toMatch(/can't tell/);
  });

  it("combines targets: the larger bound, and none when one can't tell", () => {
    const answer = (limited: RayAnswer["accuracy"]["limited"]): RayAnswer => ({
      verdict: "clear",
      unknown: [],
      accuracy: { meters: 1, note: "n", ...(limited && { limited }) },
    });
    const two = combineRayAnswers(
      [answer({ meters: 3, note: "a" }), answer({ meters: 7, note: "b" })],
      ["terrain", "draws"],
    );
    expect(two.accuracy.limited).toEqual({
      meters: 7,
      note: "terrain: a; draws: b",
    });
    const one = combineRayAnswers(
      [answer(undefined), answer({ meters: 7, note: "b" })],
      ["terrain", "draws"],
    );
    expect(one.accuracy.limited).toEqual({ meters: 7, note: "b" });
    const untold = combineRayAnswers(
      [answer({ note: "can't tell" }), answer({ meters: 7, note: "b" })],
      ["terrain", "draws"],
    );
    expect(untold.accuracy.limited!.meters).toBeUndefined();
  });

  it("combines targets' errors: stated only when every target states one, and never below the raise's bound", () => {
    // Terrain states 5 m; the draws state no error, only the raise's 50 m.
    const terrain: RayAnswer = {
      verdict: "clear",
      unknown: [],
      accuracy: { meters: 5, note: "t", limited: { meters: 2, note: "lt" } },
    };
    const draws: RayAnswer = {
      verdict: "clear",
      unknown: [],
      accuracy: { note: "d", limited: { meters: 50, note: "ld" } },
    };
    const both = combineRayAnswers([terrain, draws], ["terrain", "draws"]);
    expect(both.accuracy.meters).toBeUndefined();
    expect(both.accuracy.limited!.meters).toBe(50);
    // Every target states its error: the largest, at least the raise's bound.
    const stated = combineRayAnswers(
      [terrain, { ...draws, accuracy: { ...draws.accuracy, meters: 60 } }],
      ["terrain", "draws"],
    );
    expect(stated.accuracy.meters).toBe(60);
    expect(stated.accuracy.limited!.meters).toBeLessThanOrEqual(
      stated.accuracy.meters!,
    );
  });
});

describe("a tileset's retained geometry under a raised threshold", () => {
  /** A box volume of half-size 10 m about the origin. */
  function box(): TileVolume {
    const o = obb(
      Float64Array.from([0, 0, 0]),
      Float64Array.from([10, 0, 0, 0, 10, 0, 0, 0, 10]),
    );
    return { kind: "box", obb: o, sphere: sphereFromObb(o) };
  }
  /** A 20 m box at the origin holding one triangle across the x = 0 plane. */
  function tile(geometricError: number, sse: number): RayTile {
    return {
      children: [],
      volume: box(),
      geometry: [
        {
          positions: new Float32Array([0, -5, -5, 0, 5, -5, 0, 0, 5]),
          indices: new Uint32Array([0, 1, 2]),
          matrix: m4.mat4(),
        },
      ],
      viewMask: 0b1,
      standInMask: 0,
      geometricError,
      views: [{ sse }],
      tileset: { state: { selectedThresholds: [raisedTo(30)] } },
    };
  }

  it("states the drawn tile's geometric error as what the raise may have added", () => {
    // Refinable: a child it would refine into under the configured 16 px.
    const root = { ...tile(6, 25), children: [] as RayTile[] };
    const answers = castTilesetRays({ retainGeometry: true, root }, [
      { from: [-50, 0, 0], to: [50, 0, 0] },
    ]);
    // A leaf drawn above the configured threshold: nothing finer exists.
    expect(answers[0]!.verdict).toBe("blocked");
    expect(answers[0]!.accuracy.limited).toMatchObject({ meters: 0 });
    const parent: RayTile = {
      ...tile(6, 25),
      children: [{ ...tile(1, 5), viewMask: 0 }],
    };
    const [hit] = castTilesetRays({ retainGeometry: true, root: parent }, [
      { from: [-50, 0, 0], to: [50, 0, 0] },
    ]);
    expect(hit!.accuracy.meters).toBe(6);
    expect(hit!.accuracy.limited).toMatchObject({
      meters: 6,
      note: expect.stringMatching(/from 16 px to 30 px/),
    });
  });
});

describe("the draws backend reads the raise for the views that draw a tile", () => {
  it("one mask decides drawn and what the raise added: the views the tileset's items show it in", () => {
    const tile = new Tile(
      undefined,
      {
        geometricError: 30,
        boundingVolume: { sphere: [0, 0, 0, 10] },
        content: { uri: "root.glb" },
        children: [
          { geometricError: 0, boundingVolume: { sphere: [0, 0, 0, 10] } },
        ],
      },
      "https://tiles.test/",
      m4.mat4(),
      "REPLACE",
      {
        warnings: new Set(),
        // Shown in view 0 by the tileset's items, though the selection's
        // own mask hasn't been written (as after a show change).
        shownViews: () => 0b1,
        state: { selectedThresholds: [raisedTo(24)] },
      },
    );
    tile.state = "ready";
    tile.placement = {} as Tile["placement"];
    tile.viewState(0).sse = 20;
    const crossed: DrawnCrossing[] = [];
    untestedSpans([tile], [0, 0, 50], [0, 0, -50], 0b1, crossed);
    expect(crossed).toHaveLength(1);
    const tally = new RaiseTally();
    tally.add(crossed[0]!.draw);
    expect(tally.limited()!.meters).toBe(30);
  });
});

// ------------------------------------------------------------ the engine

const URL_ = "https://tiles.test/limit/tileset.json";

function triangle(): GltfAsset {
  return {
    meshes: [
      {
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
      },
    ],
    materials: [],
    textures: [],
    images: [],
    draws: [{ mesh: 0, material: -1, matrix: m4.mat4() }],
    featureTables: [],
    warnings: [],
  };
}

/** A 20 m root at the equator and prime meridian with 50 m error, and one finer child. */
const TILESET = {
  asset: { version: "1.1" },
  geometricError: 100,
  root: {
    geometricError: 50,
    refine: "REPLACE",
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R, 0, 0, 1],
    boundingVolume: { box: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10] },
    content: { uri: "root.gltf" },
    children: [
      {
        geometricError: 0,
        boundingVolume: { box: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10] },
        content: { uri: "child.gltf" },
      },
    ],
  },
};

/** Through the tile, from 100 m above it to 100 m below. */
const THROUGH = { from: [R + 100, 0, 0], to: [R - 100, 0, 0] };

describe("Engine.queries after a memory-forced raise of the threshold", () => {
  let engine: Engine;
  let now = 0;
  let queue = new Map<number, FrameRequestCallback>();
  let next = 1;

  beforeEach(async () => {
    now = 1000;
    queue = new Map();
    next = 1;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      queue.set(next, cb);
      return next++;
    });
    vi.stubGlobal("cancelAnimationFrame", (h: number) => queue.delete(h));
    vi.stubGlobal("fetch", async (input: string | URL) =>
      String(input) === URL_
        ? Response.json(TILESET, {
            headers: { "Content-Type": "application/json" },
          })
        : new Response("not found", { status: 404 }),
    );
    engine = await fakeEngine();
  });
  afterEach(() => {
    engine.stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function frames(n: number): Promise<void> {
    for (let i = 0; i < n; i++) {
      now += 1000 / 60;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) {
        cb(now);
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  it("states the added error, bounded by the geometric error of the tile drawn coarser than configured", async () => {
    vi.spyOn(engine, "loadGltf").mockResolvedValue(triangle());
    const world = engine.createWorld();
    const view = engine.addView({
      target: new OffscreenTarget(640, 360),
      world,
      observer: { exposure: { ev100: 15 } },
    });
    view.camera.lookAt(v3.vec3(R, 0, 0), 0, -Math.PI / 2, 100);
    // The GPU cast meets the tile 100 m down the ray.
    vi.spyOn(world, "castRays").mockImplementation(async (rays) =>
      rays.map(() => 100),
    );
    engine.start();
    // A cache too small for more than the root: the child waits to upload,
    // and the cache raises the threshold rather than leave the view blank.
    const tileset = await engine.addTileset(world, URL_, {
      cacheBytes: 1,
      maximumCacheOverflowBytes: 0,
    });
    await frames(90);
    const selection = tileset.selection;
    expect(selection.memoryAdjustedScreenSpaceError).toBeGreaterThan(
      selection.maximumScreenSpaceError,
    );
    const root = tileset.root as Tile;
    const bit = engine.viewBit(view);
    expect(root.viewMask & bit).not.toBe(0);
    expect(root.children[0]!.viewMask & bit).toBe(0);

    const query: RayQuery = {
      anchor: world.bodyAnchor(EARTH),
      seconds: 0,
      rays: [THROUGH],
      targets: ["draws"],
      view,
    };
    const answer = await engine.queries.castRays(query);
    const ray = answer.rays[0]!;
    expect(ray.verdict).toBe("blocked");
    expect(ray.accuracy.limited).toBeDefined();
    expect(ray.accuracy.limited!.meters).toBe(50);
    expect(ray.accuracy.limited!.note).toMatch(
      /memory limit raised the screen-space error threshold from 16 px/,
    );

    // Back within budget, the threshold relaxes by 1.02 a tick, in the
    // upload after each selection pass. On the last step the pass ran at
    // 1.02 times the configured threshold, and its tiles are still drawn:
    // the answer still states the raise.
    tileset.state.cacheBytes = 512 * 1024 * 1024;
    tileset.state.overflowBytes = 512 * 1024 * 1024;
    const id = engine.scene.viewIds.get(view)!;
    for (let i = 0; i < 1000 && raised(selection); i++) {
      await frames(1);
    }
    // The live threshold is relaxed; the pass that drew the tiles wasn't.
    expect(raised(selection)).toBe(false);
    expect(raised(tileset.state.selectedThresholds[id]!)).toBe(true);
    const lastStep = await engine.queries.castRays(query);
    expect(lastStep.rays[0]!.accuracy.limited).toBeDefined();
    expect(lastStep.rays[0]!.accuracy.limited!.note).toMatch(
      /from 16 px to 16\.\d px/,
    );

    // Once a pass has run under the relaxed threshold, nothing of a raise.
    for (
      let i = 0;
      i < 100 && raised(tileset.state.selectedThresholds[id]!);
      i++
    ) {
      await frames(1);
    }
    expect(raised(tileset.state.selectedThresholds[id]!)).toBe(false);
    const relaxed = await engine.queries.castRays(query);
    expect(relaxed.rays[0]!.accuracy.limited).toBeUndefined();

    // Settled, with nothing else to do: a pass whose upload relaxed the
    // threshold all the way still gets one more pass under it.
    await frames(30);
    tileset.state.selectedThresholds[id] = raisedTo(20);
    // A tick of the sleeping loop; it updates the tileset only if the
    // tileset asks to (Tileset3D.active).
    engine.wake();
    await frames(5);
    expect(raised(tileset.state.selectedThresholds[id]!)).toBe(false);
  });
});

// -------------------------------------------------------------- the globe

const EMPTY_ASSET = {
  meshes: [],
  materials: [],
  textures: [],
  images: [],
  draws: [],
  featureTables: [],
  warnings: [],
} as unknown as GltfAsset;

/** A terrain source whose tiles "load" flat 9×9 meshes at 50 m. */
async function terrain(levels: number): Promise<TerrainSource> {
  const available = Array.from({ length: levels }, (_, l) => [
    { startX: 0, startY: 0, endX: 2 ** (l + 1) - 1, endY: 2 ** l - 1 },
  ]);
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          format: "quantized-mesh-1.0",
          tiles: ["{z}/{x}/{y}.terrain"],
          available,
        }),
      ),
  );
  const loader: TerrainLoader = async (request) => ({
    asset: EMPTY_ASSET,
    info: {
      minimumHeight: 50,
      maximumHeight: 50,
      sphere: { center: [0, 0, 0], radius: 1 },
      quadrants: [
        [50, 50],
        [50, 50],
        [50, 50],
        [50, 50],
      ],
      heights: gridTile(request.rect, 9, () => 50).heights,
    },
  });
  return TerrainSource.create(
    "https://terrain.test/layer.json",
    undefined,
    loader,
    { warnings: new Set() },
  );
}

describe("terrain queries and line of sight under a raised threshold", () => {
  let engine: Engine;
  beforeEach(async () => {
    engine = await fakeEngine();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("states the drawn level's geometric error as what the raise may have added", async () => {
    const LON = 0.3;
    const LAT = 0.2;
    const source = await terrain(14);
    let tile = source.root.children.find((t) =>
      contains(t.globe!.rectangle, LON, LAT),
    )!;
    while (tile.globe!.level < 10) {
      source.expand(tile);
      tile = tile.children.find((t) => contains(t.globe!.rectangle, LON, LAT))!;
    }
    // Finer data exists (14 levels), so the configured threshold would
    // have drawn a finer tile.
    await source.loadTile(tile, new AbortController().signal);
    tile.state = "ready";

    const world = engine.createWorld();
    const globe = Globe.create(engine, world, source, {
      maximumScreenSpaceError: 2,
    });
    engine.tilesets.push(globe);
    const view: View = engine.addView({
      target: new OffscreenTarget(64, 48),
      world,
      observer: { exposure: { ev100: 15 } },
    });
    tile.viewMask = engine.viewBit(view);
    const id = engine.scene.viewIds.get(view)!;
    try {
      const down = { from: at(LON, LAT, 500), to: at(LON, LAT, -500) };
      const query: RayQuery = {
        anchor: globe.anchor,
        seconds: 0,
        rays: [down],
        targets: ["terrain"],
        view,
      };
      // What the selection pass records: the tile drawn at 3 px, under the
      // configured 2 px.
      tile.viewState(id).sse = 3;
      globe.state.selectedThresholds[id] = {
        maximumScreenSpaceError: 2,
        memoryAdjustedScreenSpaceError: 2,
      };
      const plain = await engine.queries.castRays(query);
      expect(plain.rays[0]!.accuracy.limited).toBeUndefined();

      // A pass under the cache's raise (tilesetUpdate.ts records it).
      globe.state.selectedThresholds[id] = {
        maximumScreenSpaceError: 2,
        memoryAdjustedScreenSpaceError: 4,
      };
      const raised = await engine.queries.castRays(query);
      const ray = raised.rays[0]!;
      expect(ray.verdict).toBe("blocked");
      expect(ray.accuracy.limited!.meters).toBe(tile.geometricError);
      expect(ray.accuracy.limited!.meters).toBeLessThanOrEqual(
        ray.accuracy.meters!,
      );
      expect(ray.accuracy.limited!.note).toMatch(/from 2 px to 4 px/);

      // measure's line of sight carries it through.
      const los = await terrainLineOfSight(
        at(LON, LAT, 500),
        at(LON + 1e-6, LAT, 400),
        engine.queries,
        { anchor: globe.anchor, view },
      );
      expect(los.accuracy.limited?.meters).toBe(tile.geometricError);

      // Drawn within the configured threshold: the raise added nothing.
      tile.viewState(id).sse = 1.5;
      const within = await engine.queries.castRays(query);
      expect(within.rays[0]!.accuracy.limited).toMatchObject({ meters: 0 });
    } finally {
      engine.tilesets.splice(engine.tilesets.indexOf(globe), 1);
      globe.destroy();
    }
  });
});

describe("globe selections record what queries read", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A view 2 km above (0.3, 0.2), looking down. */
  function view(): SelectionView {
    const position = at(0.3, 0.2, 2000);
    const length = Math.hypot(position[0]!, position[1]!, position[2]!);
    return {
      id: 3,
      position,
      direction: position.map((x) => -x / length) as Float64Array,
      cartographic: { longitude: 0.3, latitude: 0.2, height: 2000 },
      planes: new Float64Array(0),
      sseDenominator: 2 * Math.tan(Math.PI / 6),
      height: 1000,
    };
  }

  for (const policy of ["budgeted", "stepwise"] as const) {
    it(`${policy}: each drawn tile's screen-space error, per view`, async () => {
      const source = await terrain(4);
      const level0 = source.root.children.find((t) =>
        contains(t.globe!.rectangle, 0.3, 0.2),
      )!;
      await source.loadTile(level0, new AbortController().signal);
      level0.state = "ready";
      const selection =
        policy === "budgeted"
          ? new GlobeBudgetedSelection(source, {})
          : new GlobeStepwiseSelection(source, {});
      const result = selection.select(
        source.root,
        source.geometricError,
        view(),
      );
      expect(result.selected).toContain(level0);
      // 2 km over a level-0 tile: far coarser than the 2 px configured.
      const sse = level0.views[3]?.sse;
      expect(sse).toBeGreaterThan(selection.maximumScreenSpaceError);
      expect(Number.isFinite(sse)).toBe(true);
    });
  }
});
