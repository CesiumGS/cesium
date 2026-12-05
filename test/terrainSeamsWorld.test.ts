import { beforeAll, describe, expect, it } from "vitest";
import {
  rectangle,
  type GlobeTile,
} from "../packages/core/src/globe/TerrainSource.ts";
import {
  decodeQuantizedMesh,
  type TerrainHeights,
} from "../packages/core/src/globe/quantizedMesh.ts";
import {
  exactRender,
  runStitchJob,
  type StitchPayload,
} from "../packages/core/src/globe/terrainSeams.ts";
import type { JobSpec, Job } from "../packages/core/src/io/Jobs.ts";
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";
import { splitHigh } from "../packages/core/src/math/transforms.ts";
import {
  FLAGS_WORD,
  IMAGERY_FADE_WORD,
  IMAGERY_FROM_WORD,
  MATERIAL_FLAGS_WORD,
  MATERIAL_WORDS,
  RECORD_WORDS,
  RecordFlags,
  SKIRT_DEPTH_WORD,
  SKIRTS_OFF_SHIFT,
  TERRAIN_CLIP_WORD,
  TRANSFORM_WORD,
  TRANSFORM_WORDS,
  VIEW_MASK_WORD,
} from "../packages/core/src/render/layout.ts";
import { MaterialFlags } from "../packages/core/src/scene/contentLimits.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import type { DrawHandle } from "../packages/core/src/scene/world/types.ts";
import type { DrawSink } from "../packages/core/src/streaming/DrawSink.ts";
import type { Tile } from "../packages/core/src/streaming/Tile.ts";
import {
  removeSeams,
  seamState,
  updateSeams,
  type SeamHost,
  type SeamState,
} from "../packages/core/src/streaming/tileSeams.ts";
import {
  applyTerrainClip,
  type TilesetUpload,
} from "../packages/core/src/streaming/tilesetUpload.ts";
import {
  update,
  type TilesetUpdate,
} from "../packages/core/src/streaming/tilesetUpdate.ts";
import { fakeEngine } from "./fakeGpu.ts";

const Q = 32767;
const DEG = Math.PI / 180;

function ground(lon: number, lat: number): number {
  return (
    2600 +
    900 * Math.sin(lon / (0.013 * DEG)) * Math.cos(lat / (0.017 * DEG)) +
    37 * Math.sin(lat / (0.0021 * DEG))
  );
}

/** An n×n grid over a tile's rectangle, heights from `ground`, quantized over its own range. */
function grid(level: number, x: number, y: number, n: number) {
  const rect = rectangle({ level, x, y });
  const u: number[] = [];
  const v: number[] = [];
  const raw: number[] = [];
  const triangles: number[] = [];
  const edges: number[][] = [[], [], [], []];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      u.push(Math.round((i / (n - 1)) * Q));
      v.push(Math.round((j / (n - 1)) * Q));
      raw.push(
        ground(
          rect.west + (u[k]! / Q) * (rect.east - rect.west),
          rect.south + (v[k]! / Q) * (rect.north - rect.south),
        ),
      );
      if (i === 0) {
        edges[0]!.push(k);
      }
      if (j === 0) {
        edges[1]!.push(k);
      }
      if (i === n - 1) {
        edges[2]!.push(k);
      }
      if (j === n - 1) {
        edges[3]!.push(k);
      }
    }
  }
  for (let j = 0; j + 1 < n; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i;
      triangles.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
    }
  }
  // Vertices in order of first use, as high-water-mark coding needs.
  const order: number[] = [];
  const renumber = new Map<number, number>();
  for (const k of triangles) {
    if (!renumber.has(k)) {
      renumber.set(k, order.length);
      order.push(k);
    }
  }
  const pick = (values: number[]) => order.map((k) => values[k]!);
  u.splice(0, u.length, ...pick(u));
  v.splice(0, v.length, ...pick(v));
  raw.splice(0, raw.length, ...pick(raw));
  triangles.splice(
    0,
    triangles.length,
    ...triangles.map((k) => renumber.get(k)!),
  );
  for (const e of edges) {
    e.splice(0, e.length, ...e.map((k) => renumber.get(k)!));
  }
  // The header's float32 range, as a tile states it.
  const min = Math.fround(Math.min(...raw) - 1);
  const max = Math.fround(Math.max(...raw) + 1);
  const heights: TerrainHeights = {
    u: Uint16Array.from(u),
    v: Uint16Array.from(v),
    h: Uint16Array.from(
      raw.map((r) => Math.round(((r - min) / (max - min)) * Q)),
    ),
    triangles: Uint32Array.from(triangles),
    minimumHeight: min,
    maximumHeight: max,
  };
  return { rect, heights, edges };
}

/** The tile as quantized-mesh bytes, with a center and bounding sphere as a server writes them. */
function encode(
  heights: TerrainHeights,
  edges: number[][],
  center: Float64Array,
  radius: number,
): ArrayBuffer {
  const { u, v, h, triangles } = heights;
  const n = u.length;
  const zig = (values: ArrayLike<number>) => {
    const out = new Uint16Array(n);
    let last = 0;
    for (let k = 0; k < n; k++) {
      const d = values[k]! - last;
      out[k] = ((d << 1) ^ (d >> 15)) & 0xffff;
      last = values[k]!;
    }
    return out;
  };
  const size =
    88 + 4 + n * 6 + 4 + triangles.length * 2 + 16 + edges.flat().length * 2;
  const buffer = new ArrayBuffer(size);
  const view = new DataView(buffer);
  for (let k = 0; k < 3; k++) {
    view.setFloat64(k * 8, center[k]!, true);
    view.setFloat64(32 + k * 8, center[k]!, true);
  }
  view.setFloat32(24, heights.minimumHeight, true);
  view.setFloat32(28, heights.maximumHeight, true);
  view.setFloat64(56, radius, true);
  let pos = 88;
  view.setUint32(pos, n, true);
  pos += 4;
  for (const values of [zig(u), zig(v), zig(h)]) {
    for (const x of values) {
      view.setUint16(pos, x, true);
      pos += 2;
    }
  }
  if (pos % 2 !== 0) {
    pos++;
  }
  view.setUint32(pos, triangles.length / 3, true);
  pos += 4;
  // High-water-mark coding: vertices are first used in order here.
  let highest = 0;
  for (const k of triangles) {
    view.setUint16(pos, highest - k, true);
    pos += 2;
    if (k === highest) {
      highest++;
    }
  }
  for (const e of edges) {
    view.setUint32(pos, e.length, true);
    pos += 4;
    for (const i of e) {
      view.setUint16(pos, i, true);
      pos += 2;
    }
  }
  return buffer;
}

interface Planted {
  tile: Tile;
  mesh: MeshData;
  draw: DrawHandle;
  surfaceIndices: number;
}

const X12 = Math.floor((7.75 + 180) / (180 / 2 ** 12));
const Y12 = Math.floor((46.0 + 90) / (180 / 2 ** 12));

/** Decodes a planted tile watertight and draws it in `world`, as a tileset's upload would. */
function plant(
  world: World,
  level: number,
  x: number,
  y: number,
  n: number,
): Planted {
  const { rect, heights, edges } = grid(level, x, y, n);
  const c = Ellipsoid.WGS84.cartographicToCartesian(
    {
      longitude: (rect.west + rect.east) / 2 + 1e-7,
      latitude: (rect.south + rect.north) / 2 - 3e-8,
      height: 2650.123,
    },
    new Float64Array(3),
  );
  const size = Math.PI / 2 ** level;
  const radius = 6378137 * size * 0.8 + 1500;
  const skirt = 40;
  const { asset, info } = decodeQuantizedMesh(
    encode(heights, edges, c, radius),
    rect,
    skirt,
    { watertight: true, heightNormal: "profile" },
  );
  expect(info.seam).toBeDefined();
  // A terrain mesh carries no property textures: it is a world mesh as is.
  const mesh = asset.meshes[0]! as unknown as MeshData;
  const handle = world.addMesh(mesh);
  const m = asset.draws[0]!.matrix!;
  const draw = world.addDraw({
    mesh: handle,
    origin: Float64Array.from([m[12]!, m[13]!, m[14]!]),
    viewMask: 1,
  });
  const globe = {
    level,
    x,
    y,
    rectangle: rect,
    heights: info.heights,
    seam: info.seam,
  } as unknown as GlobeTile;
  const tile = {
    globe,
    placement: { draws: [draw] },
    viewMask: 1,
    casterMask: 0,
  } as unknown as Tile;
  return { tile, mesh, draw, surfaceIndices: info.heights!.triangles.length };
}

/** The draw's transform as the GPU table holds it: whole meters and their fraction. */
function origin(world: World, draw: DrawHandle) {
  const u32 = world.draws.recordsU32;
  const t = u32[draw.index * RECORD_WORDS + TRANSFORM_WORD]!;
  const f32 = world.draws.transforms.f32;
  const o = t * TRANSFORM_WORDS;
  return {
    hi: [f32[o]!, f32[o + 1]!, f32[o + 2]!],
    lo: [f32[o + 4]!, f32[o + 5]!, f32[o + 6]!],
  };
}

function bits(p: readonly number[]): string {
  return Array.from(new Uint32Array(Float32Array.from(p).buffer)).join(",");
}

/** Ticks until no stitch is on its way and nothing arrived (`deliver` hands the jobs' results over). */
function settle(
  host: SeamHost,
  state: SeamState,
  tiles: Tile[],
  deliver: () => void = () => {},
): number {
  for (let ticks = 1; ticks <= 8; ticks++) {
    updateSeams(host, state, tiles);
    deliver();
    if (!state.dirty && state.pending.size === 0) {
      return ticks;
    }
  }
  throw new Error("the seams didn't settle in 8 ticks");
}

/**
 * Workers as a test holds them: each job runs at once on a structured clone
 * of its payload, as a worker would receive it, and its result waits for
 * `deliver`, which applies it as the jobs' apply phase would.
 */
function heldJobs() {
  const held: (() => void)[] = [];
  let posted = 0;
  const jobs = {
    submit<R, A>(spec: JobSpec<R, A>): Job<A> {
      posted++;
      const payload = structuredClone(spec.payload) as unknown as StitchPayload;
      const result = structuredClone(runStitchJob(payload)) as unknown as R;
      let resolve!: (a: A) => void;
      const promise = new Promise<A>((r) => (resolve = r));
      held.push(() => resolve(spec.apply!(result)));
      return {
        id: posted,
        type: spec.type,
        state: "running",
        promise,
        cancel() {},
      } as unknown as Job<A>;
    },
  };
  return {
    jobs,
    deliver: () => {
      for (const f of held.splice(0)) {
        f();
      }
    },
    posted: () => posted,
    waiting: () => held.length,
  };
}

/** A tile draw's skirts taken away, by edge (`RecordFlags.skirtsOff`). */
function skirtsOff(world: World, draw: DrawHandle): number {
  return (
    (world.draws.recordsU32[draw.index * RECORD_WORDS + FLAGS_WORD]! >>>
      SKIRTS_OFF_SHIFT) &
    15
  );
}

describe("watertight terrain seams in a world (CS-1640, CS-1734)", () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = await fakeEngine();
  });

  it("stitches a level change with the tiles' own vertices, bit for bit, with no T-junction and no skirt", () => {
    const world = engine.createWorld();
    const coarse = plant(world, 12, X12, Y12, 5);
    const south = plant(world, 13, 2 * (X12 + 1), 2 * Y12, 5);
    const north = plant(world, 13, 2 * (X12 + 1), 2 * Y12 + 1, 7);
    const planted = [coarse, south, north];
    // The stitches' meshes, as the tick hands them to the world.
    const added = new Map<object, MeshData>();
    const sink = new Proxy(world, {
      get(target, key, receiver) {
        if (key === "addMesh") {
          return (mesh: MeshData) => {
            const h = target.addMesh(mesh);
            added.set(h, mesh);
            return h;
          };
        }
        const value = Reflect.get(target, key, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as unknown as DrawSink;
    const host: SeamHost = {
      world: sink,
      state: {
        source: { geometricError: 8000, wantsHeightNormal: () => "profile" },
        transitions: new Map(),
      },
    };
    const state = seamState();
    settle(
      host,
      state,
      planted.map((p) => p.tile),
    );
    expect(state.stats.seamDraws).toBeGreaterThan(0);
    const u32 = world.draws.recordsU32;
    const f32 = world.draws.recordsF32;
    // Every tile and stitch draw is on the exact path, at whole meters.
    const stitchDraws = [...state.draws.values()].map((s) => s.draw!);
    for (const d of [...planted.map((p) => p.draw), ...stitchDraws]) {
      expect(
        u32[d.index * RECORD_WORDS + FLAGS_WORD]! & RecordFlags.seamExact,
      ).not.toBe(0);
      const { hi, lo } = origin(world, d);
      expect(lo).toEqual([0, 0, 0]);
      for (const x of hi) {
        expect(Number.isInteger(x)).toBe(true);
      }
    }
    // The seam's edges hang no skirt: the coarse tile's east, the fine
    // tiles' west, and the fine pair's shared edges are off (a bit each:
    // west, south, east, north), at the depth they were decoded with.
    expect(skirtsOff(world, coarse.draw)).toBe(0b0100);
    expect(skirtsOff(world, south.draw)).toBe(0b1001);
    expect(skirtsOff(world, north.draw)).toBe(0b0011);
    expect(f32[coarse.draw.index * RECORD_WORDS + SKIRT_DEPTH_WORD]).toBe(40);

    const eye = Ellipsoid.WGS84.cartographicToCartesian(
      {
        longitude: coarse.tile.globe!.rectangle.east,
        latitude:
          (coarse.tile.globe!.rectangle.south +
            coarse.tile.globe!.rectangle.north) /
          2,
        height: 4100.37,
      },
      new Float64Array(3),
    );
    const eyeHi = Array.from(eye, (x) => splitHigh(x));
    const eyeLo = Array.from(eye, (x, k) => Math.fround(x - eyeHi[k]!));
    // The vertex stage's exact path (its float32 twin) on what the world
    // holds: the GPU table's whole meters and the mesh's float32 offsets.
    const render = (draw: DrawHandle, mesh: MeshData, i: number) =>
      exactRender(
        origin(world, draw).hi,
        [
          mesh.positions[i * 3]!,
          mesh.positions[i * 3 + 1]!,
          mesh.positions[i * 3 + 2]!,
        ],
        eyeHi,
        eyeLo,
      );
    // Every stitch vertex is one of the tiles' own, to the bit.
    const tileVertices = new Set<string>();
    for (const p of planted) {
      const n = p.tile.globe!.heights!.u.length;
      for (let i = 0; i < n; i++) {
        tileVertices.add(bits(render(p.draw, p.mesh, i)));
      }
    }
    const uses = new Map<string, number>();
    const add = (a: string, b: string) => {
      if (a !== b) {
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    };
    let stitchVertices = 0;
    for (const s of state.draws.values()) {
      const d = s.draw!;
      const mesh = added.get(s.mesh!)!;
      const at = (i: number) => bits(render(d, mesh, i));
      for (let i = 0; i < mesh.positions.length / 3; i++) {
        expect(tileVertices.has(at(i))).toBe(true);
        stitchVertices++;
      }
      for (let k = 0; k < mesh.indices.length; k += 3) {
        const [a, b, c] = [0, 1, 2].map((s) => at(mesh.indices[k + s]!));
        add(a!, b!);
        add(b!, c!);
        add(c!, a!);
      }
    }
    expect(stitchVertices).toBeGreaterThan(0);
    // Watertight: the tiles' own surfaces and the stitches share every edge
    // but the planted area's border, which no other tile meets.
    const cr = coarse.tile.globe!.rectangle;
    const sr = south.tile.globe!.rectangle;
    const nr = north.tile.globe!.rectangle;
    const near = (x: number, y: number) => Math.abs(x - y) < 1e-11;
    const outer = new Map<string, boolean>();
    for (const p of planted) {
      const t = p.tile.globe!;
      const r = t.rectangle;
      const at = (i: number) => bits(render(p.draw, p.mesh, i));
      for (let i = 0; i < t.heights!.u.length; i++) {
        const lon = r.west + (t.heights!.u[i]! / Q) * (r.east - r.west);
        const lat = r.south + (t.heights!.v[i]! / Q) * (r.north - r.south);
        outer.set(
          at(i),
          near(lon, cr.west) ||
            near(lon, sr.east) ||
            near(lat, cr.south) ||
            near(lat, sr.south) ||
            near(lat, cr.north) ||
            near(lat, nr.north),
        );
      }
      for (let k = 0; k < p.surfaceIndices; k += 3) {
        const [a, b, c] = [0, 1, 2].map((s) => at(p.mesh.indices[k + s]!));
        add(a!, b!);
        add(b!, c!);
        add(c!, a!);
      }
    }
    const border = (key: string) => {
      const [a, b] = key.split("|");
      return outer.get(a!) === true && outer.get(b!) === true;
    };
    for (const [key, n] of uses) {
      if (border(key)) {
        expect(n).toBeLessThanOrEqual(2);
      } else {
        expect(n, `edge ${key}`).toBe(2);
      }
    }
    // The tileset destroyed: the stitches go, and the skirts come back.
    removeSeams(sink, state);
    expect(state.draws.size).toBe(0);
    for (const p of planted) {
      expect(skirtsOff(world, p.draw)).toBe(0);
    }
  });

  it("builds each seam once in a worker, and keeps the skirts until its stitch and corners are drawn", async () => {
    const world = engine.createWorld();
    const coarse = plant(world, 12, X12, Y12, 5);
    const south = plant(world, 13, 2 * (X12 + 1), 2 * Y12, 5);
    const north = plant(world, 13, 2 * (X12 + 1), 2 * Y12 + 1, 7);
    const planted = [coarse, south, north];
    const tiles = planted.map((p) => p.tile);
    const workers = heldJobs();
    const host: SeamHost = {
      world,
      state: {
        source: {
          geometricError: 8000,
          wantsHeightNormal: () => "profile",
          jobs: workers.jobs,
        },
        transitions: new Map(),
      },
    };
    const state = seamState();
    // The first tick plans the seams and posts their stitches: none is back,
    // so no draw and no skirt taken away.
    updateSeams(host, state, tiles);
    expect(workers.posted()).toBe(1);
    expect(state.pending.size).toBeGreaterThan(0);
    expect(state.stats.seamDraws).toBe(0);
    for (const p of planted) {
      expect(skirtsOff(world, p.draw)).toBe(0);
    }
    // A tick with them still on the way changes nothing and asks again for nothing.
    updateSeams(host, state, tiles);
    expect(workers.posted()).toBe(1);
    // The stitches arrive: drawn on the next tick, and the corners asked for.
    workers.deliver();
    await Promise.resolve();
    updateSeams(host, state, tiles);
    expect(state.stats.seamDraws).toBeGreaterThan(0);
    settle(host, state, tiles, workers.deliver);
    expect(skirtsOff(world, coarse.draw)).toBe(0b0100);
    expect(skirtsOff(world, south.draw)).toBe(0b1001);
    expect(skirtsOff(world, north.draw)).toBe(0b0011);
    const builds = state.stats.seamBuilds;
    const jobs = workers.posted();
    expect(builds).toBe(2);
    expect(state.stats.seamWorkerMs).toBeGreaterThanOrEqual(0);
    // A second view drawing the same tiles: the same seams, built before.
    for (const t of tiles) {
      (t as { viewMask: number }).viewMask = 3;
    }
    settle(host, state, tiles, workers.deliver);
    expect(state.stats.seamBuilds).toBe(builds);
    expect(workers.posted()).toBe(jobs);
    const u32 = world.draws.recordsU32;
    for (const s of state.draws.values()) {
      expect(u32[s.draw!.index * RECORD_WORDS + VIEW_MASK_WORD]).toBe(3);
    }
    // The north tile leaves: the coarse tile's east edge is no longer
    // covered, and gets its skirt back; nothing is built.
    settle(host, state, [coarse.tile, south.tile], workers.deliver);
    expect(state.stats.seamBuilds).toBe(builds);
    expect(skirtsOff(world, coarse.draw)).toBe(0);
    expect(skirtsOff(world, south.draw)).toBe(0);
  });

  it("keeps the skirts where four tiles meet until the corner's patch is drawn", async () => {
    const world = engine.createWorld();
    const x = 2 * X12;
    const y = 2 * Y12;
    const sw = plant(world, 13, x, y, 4);
    const se = plant(world, 13, x + 1, y, 5);
    const nw = plant(world, 13, x, y + 1, 6);
    const ne = plant(world, 13, x + 1, y + 1, 4);
    const planted = [sw, se, nw, ne];
    const tiles = planted.map((p) => p.tile);
    const workers = heldJobs();
    const host: SeamHost = {
      world,
      state: {
        source: {
          geometricError: 8000,
          wantsHeightNormal: () => "profile",
          jobs: workers.jobs,
        },
        transitions: new Map(),
      },
    };
    const state = seamState();
    updateSeams(host, state, tiles);
    workers.deliver();
    await Promise.resolve();
    // The four edge stitches are drawn and the middle's corner is asked
    // for: every inner edge ends there, so every skirt stays.
    updateSeams(host, state, tiles);
    expect(state.stats.seamBuilds).toBe(4);
    expect(state.stats.seamDraws).toBeGreaterThan(0);
    expect(workers.waiting()).toBe(1);
    for (const p of planted) {
      expect(skirtsOff(world, p.draw)).toBe(0);
    }
    settle(host, state, tiles, workers.deliver);
    expect(state.stats.seamCorners).toBe(1);
    expect(skirtsOff(world, sw.draw)).toBe(0b1100);
    expect(skirtsOff(world, se.draw)).toBe(0b1001);
    expect(skirtsOff(world, nw.draw)).toBe(0b0110);
    expect(skirtsOff(world, ne.draw)).toBe(0b0011);
  });

  it("draws each stitch with its holder's terrain regions and material, as they change", () => {
    const world = engine.createWorld();
    const coarse = plant(world, 12, X12, Y12, 5);
    const south = plant(world, 13, 2 * (X12 + 1), 2 * Y12, 5);
    const north = plant(world, 13, 2 * (X12 + 1), 2 * Y12 + 1, 7);
    const planted = [coarse, south, north];
    const tiles = planted.map((p) => p.tile);
    const host: SeamHost = {
      world,
      state: {
        source: { geometricError: 8000, wantsHeightNormal: () => "profile" },
        transitions: new Map(),
      },
    };
    const state = seamState();
    settle(host, state, tiles);
    // A hole (opacity 0) over the south tile, glass (opacity 0.4) over the
    // north one, as `terrain.addRegion` uploads them.
    const hole = world.addTerrainClipRegion(new Float32Array(0), 0);
    const glass = world.addTerrainClipRegion(new Float32Array(0), 0.4);
    let regions = new Map<Tile, number>([
      [south.tile, 1 << hole],
      [north.tile, 1 << glass],
    ]);
    const tileset = {
      world,
      state: {
        source: {
          clips: {
            maskFor: (r: unknown) =>
              regions.get(tiles.find((t) => t.globe!.rectangle === r)!) ?? 0,
            blendedMask: 1 << glass,
          },
        },
        ownMaterials: new Map<number, number>(),
        blendedTwins: new Map<number, number>(),
      },
    } as unknown as TilesetUpload;
    const u32 = world.draws.recordsU32;
    const clipOf = (d: DrawHandle) =>
      u32[d.index * RECORD_WORDS + TERRAIN_CLIP_WORD]!;
    const blended = (d: DrawHandle) =>
      (world.draws.materialsU32[
        world.drawMaterial(d)! * MATERIAL_WORDS + MATERIAL_FLAGS_WORD
      ]! &
        MaterialFlags.alphaBlend) !==
      0;
    const holders = new Set([...state.draws.values()].map((s) => s.holder));
    expect(holders.has(south.tile)).toBe(true);
    expect(holders.has(north.tile)).toBe(true);
    // The regions reach the tiles (Tileset3D.regionsChanged), then a tick.
    for (const t of tiles) {
      applyTerrainClip(tileset, t);
    }
    updateSeams(host, state, tiles);
    expect(clipOf(south.draw)).toBe(1 << hole);
    expect(blended(north.draw)).toBe(true);
    for (const s of state.draws.values()) {
      const lead = s.holder.placement!.draws[0]!;
      expect(clipOf(s.draw!)).toBe(clipOf(lead));
      expect(world.drawMaterial(s.draw!)).toBe(world.drawMaterial(lead));
      if (s.holder === south.tile) {
        // Cut where the hole is, as its tile: no strip left standing.
        expect(clipOf(s.draw!)).toBe(1 << hole);
        expect(blended(s.draw!)).toBe(false);
      }
      if (s.holder === north.tile) {
        // Blended as its tile, not opaque.
        expect(clipOf(s.draw!)).toBe(1 << glass);
        expect(blended(s.draw!)).toBe(true);
      }
    }
    // The regions leave: the stitches go back with their tiles.
    regions = new Map();
    for (const t of tiles) {
      applyTerrainClip(tileset, t);
    }
    updateSeams(host, state, tiles);
    for (const s of state.draws.values()) {
      expect(clipOf(s.draw!)).toBe(0);
      expect(blended(s.draw!)).toBe(false);
    }
  });

  it("cross-fades each stitch's imagery with its holder's, a frozen selection's too", () => {
    const world = engine.createWorld();
    const coarse = plant(world, 12, X12, Y12, 5);
    const south = plant(world, 13, 2 * (X12 + 1), 2 * Y12, 5);
    const north = plant(world, 13, 2 * (X12 + 1), 2 * Y12 + 1, 7);
    const tiles = [coarse, south, north].map((p) => p.tile);
    const host: SeamHost = {
      world,
      state: {
        source: { geometricError: 8000, wantsHeightNormal: () => "profile" },
        transitions: new Map(),
      },
    };
    const state = seamState();
    settle(host, state, tiles);
    expect(state.draws.size).toBeGreaterThan(0);
    const u32 = world.draws.recordsU32;
    const f32 = world.draws.recordsF32;
    const fadeOf = (d: DrawHandle) => {
      const o = d.index * RECORD_WORDS;
      return [u32[o + IMAGERY_FROM_WORD]!, f32[o + IMAGERY_FADE_WORD]!];
    };
    const following = () => {
      for (const s of state.draws.values()) {
        expect(fadeOf(s.draw!)).toEqual(fadeOf(s.holder.placement!.draws[0]!));
      }
    };
    // A tile's imagery cross-fades: its stitches fade with it on the next tick.
    world.setImageryFade(south.draw, 0x1234, 2.5);
    updateSeams(host, state, tiles);
    expect(fadeOf(south.draw)).toEqual([0x1234, 2.5]);
    following();
    // Frozen (Tileset3D.freezeSelection): no plan, but still a follow.
    world.setImageryFade(north.draw, 0x4321, 7.5);
    world.setImageryFade(south.draw, 0, 0);
    const frozen = {
      world,
      state: { frozen: true, destroyed: false, seams: state, masked: [] },
    } as unknown as TilesetUpdate;
    const updates = state.stats.seamUpdates;
    update(frozen, []);
    expect(state.stats.seamUpdates).toBe(updates);
    expect(fadeOf(north.draw)).toEqual([0x4321, 7.5]);
    following();
  });
});
