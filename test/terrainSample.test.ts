// Terrain as a styling input (CS-1206): heights and gradients at many
// points, sampled by jobs on the workers. The page does nothing per point.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  interpolateHeight,
  type Rectangle,
  type TerrainHeights,
} from "../packages/core/src/globe/quantizedMesh.ts";
import {
  TERRAIN_LOCATE_JOB,
  TERRAIN_SAMPLE_JOB,
  locateTiles,
  sampleTerrain,
  terrainLocateTransfer,
  terrainSampleTransfer,
  tileAddress,
  type SampleTile,
  type TerrainLocatePayload,
  type TerrainSamplePayload,
  type TerrainSamples,
} from "../packages/core/src/globe/terrainSample.ts";
import {
  TerrainSource,
  rectangle as tileRectangle,
  type TerrainLoader,
} from "../packages/core/src/globe/TerrainSource.ts";
import { compileTerrainClip } from "../packages/core/src/globe/terrainClip.ts";
import { Jobs, type JobMessage } from "../packages/core/src/io/Jobs.ts";
import { BUILT_IN_JOB_TYPES } from "../packages/core/src/io/workerDecoders.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import type { Tile } from "../packages/core/src/streaming/Tile.ts";
import { contains, gridTile } from "./terrainRayFixtures.ts";

const TILE: Rectangle = { west: 0.3, south: 0.2, east: 0.302, north: 0.202 };

/** A plane tilted both ways, meters: interpolation on it is exact. */
const slope = (lon: number, lat: number) =>
  40 + (lon - 0.3) * 3e5 + (lat - 0.2) * 1e5;

// WGS84: equatorial and polar radii, and its radii of curvature at a
// latitude and height, meters per radian.
const WGS84: [number, number] = [6378137, 6356752.3142451793];
const A = WGS84[0];
const E2 = 1 - (WGS84[1] / WGS84[0]) ** 2;
function metersPerRadian(lat: number, h: number) {
  const w2 = 1 - E2 * Math.sin(lat) ** 2;
  return {
    east: (A / Math.sqrt(w2) + h) * Math.cos(lat),
    north: (A * (1 - E2)) / w2 ** 1.5 + h,
  };
}

const pairs = (...points: [number, number][]) =>
  new Float64Array(points.flat());

/** A sample job's payload: every point on tile 0 unless `slot` says. */
function payload(
  points: [number, number][],
  tiles: (SampleTile | null)[],
  more: Partial<TerrainSamplePayload> = {},
): TerrainSamplePayload {
  return {
    positions: pairs(...points),
    slot: new Int32Array(points.length),
    tiles,
    flat: false,
    ellipsoid: WGS84,
    clips: [],
    ...more,
  };
}

describe("sampleTerrain (the sample job's body)", () => {
  const heights = gridTile(TILE, 5, slope).heights;
  const points: [number, number][] = [
    [0.3005, 0.2005],
    [0.3013, 0.2017],
    [0.3019, 0.2002],
  ];

  it("answers each point's height as interpolateHeight does", () => {
    const s = sampleTerrain(payload(points, [{ rectangle: TILE, heights }]));
    points.forEach(([lon, lat], i) => {
      expect(s.found[i]).toBe(1);
      const expected = interpolateHeight(
        heights,
        (lon - TILE.west) / (TILE.east - TILE.west),
        (lat - TILE.south) / (TILE.north - TILE.south),
      )!;
      expect(s.heights[i]).toBeCloseTo(expected, 9);
    });
  });

  it("answers the slope east and north, at the point's height above the ellipsoid", () => {
    // The plane 100 km up, so the radii's height term is 1.6%: well above
    // the 16-bit heights' error (under 0.02% here).
    const high = gridTile(TILE, 5, (lon, lat) => 1e5 + slope(lon, lat)).heights;
    const s = sampleTerrain(
      payload(points, [{ rectangle: TILE, heights: high }]),
    );
    points.forEach(([, lat], i) => {
      // The plane rises 300 km per radian of longitude and 100 km per
      // radian of latitude.
      const r = metersPerRadian(lat, s.heights[i]!);
      expect(s.gradients[2 * i]! / (300_000 / r.east)).toBeCloseTo(1, 3);
      expect(s.gradients[2 * i + 1]! / (100_000 / r.north)).toBeCloseTo(1, 3);
    });
  });

  it("skips a degenerate triangle as interpolateHeight does", () => {
    // Triangle 0 is three points on one line (v = 0): its weights are NaN.
    const t: TerrainHeights = {
      u: new Uint16Array([0, 32767, 0, 32767, 16384]),
      v: new Uint16Array([0, 0, 32767, 32767, 0]),
      h: new Uint16Array([0, 32767, 0, 32767, 16384]),
      triangles: new Uint32Array([0, 4, 1, 0, 1, 2, 1, 3, 2]),
      minimumHeight: 0,
      maximumHeight: 100,
    };
    const unit: Rectangle = { west: 0, south: 0, east: 1, north: 1 };
    const s = sampleTerrain(
      payload([[0.3, 0]], [{ rectangle: unit, heights: t }]),
    );
    expect(s.found[0]).toBe(1);
    expect(s.heights[0]).toBeCloseTo(interpolateHeight(t, 0.3, 0)!, 9);
    expect(Number.isFinite(s.gradients[0])).toBe(true);
  });

  it("reads the tile each point's slot names, and none where it is -1 or the tile left", () => {
    const flat10 = gridTile(TILE, 3, () => 10).heights;
    const flat20 = gridTile(TILE, 3, () => 20).heights;
    const s = sampleTerrain(
      payload(
        [
          [0.3005, 0.2005],
          [0.3005, 0.2005],
          [0.3005, 0.2005],
          [0.3005, 0.2005],
        ],
        [
          { rectangle: TILE, heights: flat10 },
          { rectangle: TILE, heights: flat20 },
          null,
        ],
        { slot: new Int32Array([1, 0, -1, 2]) },
      ),
    );
    expect(Array.from(s.found)).toEqual([1, 1, 0, 0]);
    expect(s.heights[0]).toBe(20);
    expect(s.heights[1]).toBe(10);
    expect(s.heights[2]).toBeNaN();
    expect(s.gradients[5]).toBeNaN();
  });

  it("marks a point outside its tile's triangles missing, with NaN height and slope", () => {
    const corner = gridTile(TILE, 2, () => 5).heights;
    // One triangle only (south-west, south-east, north-west): the
    // north-east half is empty.
    const half = { ...corner, triangles: corner.triangles.slice(0, 3) };
    const s = sampleTerrain(
      payload(
        [
          [0.3015, 0.2015],
          [0.3015, 0.2001],
        ],
        [{ rectangle: TILE, heights: half }],
      ),
    );
    expect(Array.from(s.found)).toEqual([0, 1]);
    expect(s.heights[0]).toBeNaN();
    expect(s.gradients[0]).toBeNaN();
    expect(s.gradients[1]).toBeNaN();
  });

  it("answers height 0 and slope 0 on the ellipsoid without terrain", () => {
    const s = sampleTerrain(
      payload(
        [
          [1, 0.5],
          [-2, -0.1],
        ],
        [],
        { flat: true },
      ),
    );
    expect(Array.from(s.found)).toEqual([1, 1]);
    expect(Array.from(s.heights)).toEqual([0, 0]);
    expect(Array.from(s.gradients)).toEqual([0, 0, 0, 0]);
  });

  it("marks a point at a pole missing: east has no direction there", () => {
    const s = sampleTerrain(
      payload(
        [
          [0.5, Math.PI / 2],
          [0.5, -Math.PI / 2],
          [0.5, Math.PI / 2 - 1e-6],
        ],
        [],
        { flat: true },
      ),
    );
    expect(Array.from(s.found)).toEqual([0, 0, 1]);
    expect(s.heights[0]).toBeNaN();
    expect(s.gradients[0]).toBeNaN();
  });

  it("marks everything missing under a region over the whole globe", () => {
    const s = sampleTerrain(
      payload([[1, 0.5]], [], { flat: true, clips: [{ everywhere: true }] }),
    );
    expect(Array.from(s.found)).toEqual([0]);
  });

  it("hands every array back rather than copying it", () => {
    const s = sampleTerrain(payload([[1, 0.5]], [], { flat: true }));
    expect(terrainSampleTransfer(s)).toEqual([
      s.positions.buffer,
      s.heights.buffer,
      s.gradients.buffer,
      s.found.buffer,
    ]);
    const l = locateTiles({
      positions: pairs([1, 0.5]),
      index: new Int32Array(0),
    });
    expect(terrainLocateTransfer(l)).toEqual([
      l.positions.buffer,
      l.slot.buffer,
      l.used.buffer,
    ]);
  });

  it("are the content worker's own job types", () => {
    expect(BUILT_IN_JOB_TYPES.has(TERRAIN_LOCATE_JOB)).toBe(true);
    expect(BUILT_IN_JOB_TYPES.has(TERRAIN_SAMPLE_JOB)).toBe(true);
  });
});

describe("locateTiles (the locate job's body)", () => {
  it("addresses tiles as the terrain source's geographic tiling does", () => {
    for (const [lon, lat] of [
      [0.3, 0.2],
      [-3.1, -1.5],
      [3.1, 1.5],
      [-0.0001, 0.0001],
    ] as const) {
      for (let level = 0; level < 12; level++) {
        const { x, y } = tileAddress(level, lon, lat);
        expect(contains(tileRectangle({ level, x, y }), lon, lat)).toBe(true);
      }
    }
  });

  // A path of four levels over (0.3, 0.2), with heights at levels 0, 1 and
  // 3; level 2's tile has none.
  const path = [0, 1, 2, 3].map((level) => ({
    level,
    ...tileAddress(level, 0.3, 0.2),
  }));
  const index = new Int32Array(
    path.flatMap(({ level, x, y }) => [level, x, y, level === 2 ? 0 : 1]),
  );

  it("finds each point's deepest tile with heights on its path, and lists the tiles used once each", () => {
    const l = locateTiles({
      positions: pairs([0.3, 0.2], [0.3001, 0.2001], [0.3, -1.2], [5, 0]),
      index,
    });
    // Points 0 and 1 share level 3's tile (entry 3); point 2 leaves the
    // path after level 0 (entry 0); point 3 lies outside the tiling.
    expect(Array.from(l.used)).toEqual([3, 0]);
    expect(Array.from(l.slot)).toEqual([0, 0, 1, -1]);
  });

  it("stops where the path leaves the index, as sampleHeight's walk does", () => {
    // Level 3 is missing from the path, so level 4's tile under the point
    // is unreachable: the finest tile is level 1's.
    const level4 = { level: 4, ...tileAddress(4, 0.3, 0.2) };
    const gap = new Int32Array([
      ...index.slice(0, 12),
      level4.level,
      level4.x,
      level4.y,
      1,
    ]);
    const l = locateTiles({ positions: pairs([0.3, 0.2]), index: gap });
    expect(Array.from(l.used)).toEqual([1]);
  });
});

// TerrainSource.sampleJob on a source whose tiles carry the tilted plane.

const EMPTY_ASSET = {
  meshes: [],
  materials: [],
  textures: [],
  images: [],
  draws: [],
  featureTables: [],
  warnings: [],
} as unknown as GltfAsset;

async function terrain(): Promise<TerrainSource> {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          format: "quantized-mesh-1.0",
          tiles: ["{z}/{x}/{y}.terrain"],
          available: Array.from({ length: 4 }, (_, l) => [
            { startX: 0, startY: 0, endX: 2 ** (l + 1) - 1, endY: 2 ** l - 1 },
          ]),
        }),
      ),
  );
  const loader: TerrainLoader = async (request) => ({
    asset: EMPTY_ASSET,
    info: {
      minimumHeight: 0,
      maximumHeight: 1000,
      sphere: { center: [0, 0, 0], radius: 1 },
      quadrants: [
        [0, 1000],
        [0, 1000],
        [0, 1000],
        [0, 1000],
      ],
      // With normals, as real tiles carry: the sample job never needs them.
      heights: {
        ...gridTile(request.rect, 9, slope).heights,
        normals: new Uint8Array(2 * 81),
      },
    },
  });
  return TerrainSource.create(
    "https://terrain.test/layer.json",
    undefined,
    loader,
    { warnings: new Set() },
  );
}

/** The tile at `level` over a point, loaded, expanding on the way. */
async function loadTo(
  source: TerrainSource,
  level: number,
  lon = 0.3,
  lat = 0.2,
): Promise<Tile> {
  let tile = source.root.children.find((t) =>
    contains(t.globe!.rectangle, lon, lat),
  )!;
  for (;;) {
    if (!tile.globe!.heights) {
      await source.loadTile(tile, new AbortController().signal);
      tile.state = "ready";
    }
    if (tile.globe!.level >= level) {
      return tile;
    }
    if (tile.children.length === 0) {
      source.expand(tile);
    }
    tile = tile.children.find((t) => contains(t.globe!.rectangle, lon, lat))!;
  }
}

/**
 * A job system whose one worker runs the jobs' bodies here: each payload
 * goes through a structured clone with its transfer list, as `postMessage`
 * does. `between` runs after the locate job, before its reply.
 */
function inlineJobs(between?: () => void) {
  const posted: JobMessage[] = [];
  const jobs: Jobs = new Jobs({
    size: 1,
    post: (_worker, message, transfer) => {
      posted.push(message);
      if (message.type === "cancel") {
        return;
      }
      const copy = structuredClone(message, { transfer });
      let result: unknown;
      let back: Transferable[];
      if (copy.type === TERRAIN_LOCATE_JOB) {
        const l = locateTiles(copy as unknown as TerrainLocatePayload);
        between?.();
        [result, back] = [l, terrainLocateTransfer(l)];
      } else {
        expect(copy.type).toBe(TERRAIN_SAMPLE_JOB);
        const s = sampleTerrain(copy as unknown as TerrainSamplePayload);
        [result, back] = [s, terrainSampleTransfer(s)];
      }
      queueMicrotask(() =>
        jobs.reply({
          id: message.id,
          ok: true,
          result: structuredClone(result, { transfer: back }),
        }),
      );
    },
  });
  return { jobs, posted };
}

const sampleMessage = (posted: JobMessage[]) =>
  posted.find(
    (m) => m.type === TERRAIN_SAMPLE_JOB,
  ) as unknown as TerrainSamplePayload;

describe("TerrainSource.sampleJob", () => {
  afterEach(() => vi.unstubAllGlobals());

  const points: [number, number][] = [
    [0.3, 0.2],
    [0.30004, 0.20007],
    [0.29, 0.21],
    [-2, -0.5],
  ];

  it("answers on workers what sampleHeight answers, and leaves the caller's array alone", async () => {
    const source = await terrain();
    await loadTo(source, 3);
    const { jobs, posted } = inlineJobs();
    source.jobs = jobs;
    const positions = pairs(...points);
    const job = source.sampleJob(positions);
    expect(Array.from(positions)).toEqual(points.flat()); // copied, not taken
    const s: TerrainSamples = await job.promise;
    expect(posted.map((m) => m.type)).toEqual([
      TERRAIN_LOCATE_JOB,
      TERRAIN_SAMPLE_JOB,
    ]);
    expect(Array.from(s.positions)).toEqual(points.flat());
    points.forEach(([lon, lat], i) => {
      const expected = source.sampleHeight(lon, lat);
      if (expected === undefined) {
        expect(s.found[i]).toBe(0);
        expect(s.heights[i]).toBeNaN();
      } else {
        expect(s.found[i]).toBe(1);
        expect(s.heights[i]).toBeCloseTo(expected, 9);
      }
    });
    // Nothing is loaded at the last point.
    expect(s.found[3]).toBe(0);
    expect(s.found[0]).toBe(1);
  });

  it("copies a subarray's points, never detaching the buffer around them", async () => {
    const source = await terrain();
    await loadTo(source, 1);
    source.jobs = inlineJobs().jobs;
    const backing = new Float64Array([9, 9, 0.3, 0.2, 9, 9]);
    const s = await source.sampleJob(backing.subarray(2, 4)).promise;
    expect(Array.from(backing)).toEqual([9, 9, 0.3, 0.2, 9, 9]);
    expect(Array.from(s.positions)).toEqual([0.3, 0.2]);
  });

  it("sends each point's finest tile once, without normals, and no surface in the index", async () => {
    // Loaded paths at three places: near 0.3 east, and either side of
    // the antimeridian. Points sit only either side of the antimeridian.
    const source = await terrain();
    await loadTo(source, 3);
    const east = await loadTo(source, 3, Math.PI - 0.01, 0.2);
    const west = await loadTo(source, 3, -Math.PI + 0.01, 0.2);
    const { jobs, posted } = inlineJobs();
    source.jobs = jobs;
    const s = await source.sampleJob(
      pairs(
        [Math.PI - 0.01, 0.2],
        [Math.PI - 0.0101, 0.2001],
        [-Math.PI + 0.01, 0.2],
      ),
    ).promise;
    expect(Array.from(s.found)).toEqual([1, 1, 1]);
    const locate = posted[0] as unknown as TerrainLocatePayload;
    expect(Object.keys(locate).sort()).toEqual([
      "id",
      "index",
      "positions",
      "type",
    ]);
    expect(locate.index).toBeInstanceOf(Int32Array);
    const tiles = sampleMessage(posted).tiles;
    // Two surfaces: the finest at each side, not their ancestors, not the
    // tiles between them, and not the path near 0.3 east.
    expect(tiles).toHaveLength(2);
    expect(tiles.map((t) => t!.heights.u).sort()).toEqual(
      [east.globe!.heights!.u, west.globe!.heights!.u].sort(),
    );
    for (const t of tiles) {
      expect(Object.keys(t!.heights).sort()).toEqual([
        "h",
        "maximumHeight",
        "minimumHeight",
        "triangles",
        "u",
        "v",
      ]);
    }
  });

  it("marks a point missing when its tile unloads between the two jobs", async () => {
    const source = await terrain();
    const finest = await loadTo(source, 3);
    const { jobs } = inlineJobs(() => source.unloadTile(finest));
    source.jobs = jobs;
    const s = await source.sampleJob(pairs([0.3, 0.2])).promise;
    expect(Array.from(s.found)).toEqual([0]);
  });

  it("marks points inside a clip region missing, on the worker, as clippedAt does", async () => {
    const source = await terrain();
    await loadTo(source, 3);
    const { jobs, posted } = inlineJobs();
    source.jobs = jobs;
    const R = Math.PI / 180;
    const region = {
      rectangle: {
        west: 0.2999 / R,
        south: 0.1999 / R,
        east: 0.3001 / R,
        north: 0.2001 / R,
      },
    };
    source.clips.add({
      clip: { region },
      shape: compileTerrainClip(region),
      slot: 0,
      opacity: 0,
      ground: false,
      pickThrough: false,
    });
    const inside: [number, number][] = [
      [0.3, 0.2],
      [0.30009, 0.20009],
    ];
    const outside: [number, number][] = [
      [0.30004, 0.20017],
      [0.29985, 0.2],
    ];
    const s = await source.sampleJob(pairs(...inside, ...outside)).promise;
    expect(Array.from(s.found)).toEqual([0, 0, 1, 1]);
    expect(s.heights[0]).toBeNaN();
    expect(s.gradients[0]).toBeNaN();
    for (const [lon, lat] of inside) {
      expect(source.sampleHeight(lon, lat)).toBeUndefined();
    }
    for (const [lon, lat] of outside) {
      expect(source.sampleHeight(lon, lat)).toBeDefined();
    }
    expect(sampleMessage(posted).clips).toHaveLength(1);
  });

  it("cancels both jobs with its signal", async () => {
    const source = await terrain();
    await loadTo(source, 1);
    const posted: JobMessage[] = [];
    source.jobs = new Jobs({ size: 1, post: (_w, m) => posted.push(m) });
    const abort = new AbortController();
    const job = source.sampleJob(pairs([0.3, 0.2]), { signal: abort.signal });
    abort.abort();
    await expect(job.promise).rejects.toThrow(/Abort/);
    expect(job.state).toBe("canceled");
    expect(posted.map((m) => m.type)).toEqual([TERRAIN_LOCATE_JOB, "cancel"]);
  });

  it("refuses without a job system, and an odd count of numbers", async () => {
    const source = await terrain();
    expect(() => source.sampleJob(pairs([0.3, 0.2]))).toThrow(/no job system/);
    source.jobs = inlineJobs().jobs;
    expect(() => source.sampleJob(new Float64Array(3))).toThrow(/pairs/);
  });
});
