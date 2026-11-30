// A pick on a tile of many one-feature primitives that each declare the
// whole property table (CS-1442), on the fake GPU (test/fakeGpu.ts), named
// in global scope by a 64-bit property. Stable IDs were once computed for
// every row of every primitive's table (primitives × rows), not for the
// features each primitive draws, and a pick on such a tile didn't return.
// A pick now computes the identity of its one hit (CS-1606), and the index
// from IDs back to draws holds the features each primitive draws.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { IdentityTable } from "../packages/core/src/scene/identity.ts";
import { featureLocals } from "../packages/core/src/scene/world/meshes.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;
const URL_ = "https://tiles.test/many/tileset.json";
/** Primitives in the tile, each drawing one feature of a table this long. */
const PRIMITIVES = 3000;

/** Row `row`'s 64-bit key, above 2⁵³ (CS-1363's key text: decimal digits). */
const partKey = (row: number) => 2n ** 60n + BigInt(row) * 3n;

/**
 * One tile of `PRIMITIVES` triangles: primitive i draws feature i only, and
 * declares every row of the table.
 */
function manyPrimitives(): GltfAsset {
  const meshes = Array.from({ length: PRIMITIVES }, (_, i) => ({
    positions: new Float32Array([0, -1, i, 0, 1, i, 0, 0, i + 1]),
    normals: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
    indices: new Uint32Array([0, 1, 2]),
    featureIds: Uint32Array.of(i, i, i),
    featureCount: PRIMITIVES,
    featureTable: 0,
    featureSets: [
      {
        index: 0,
        featureCount: PRIMITIVES,
        kind: "attribute" as const,
        propertyTable: 0,
      },
    ],
    identitySet: 0,
  }));
  return {
    meshes,
    materials: [],
    textures: [],
    images: [],
    draws: meshes.map((_, i) => ({
      mesh: i,
      material: -1,
      matrix: m4.mat4(),
      path: `n${i}/p0`,
    })),
    featureTables: [
      {
        count: PRIMITIVES,
        columns: {
          PartKey: Array.from({ length: PRIMITIVES }, (_, row) => partKey(row)),
        },
      },
    ],
    warnings: [],
  };
}

const tilesetJson = {
  asset: { version: "1.1", gltfUpAxis: "Z" },
  geometricError: 1000,
  root: {
    geometricError: 1000,
    refine: "ADD",
    boundingVolume: { box: [R, 0, 0, 5000, 0, 0, 0, 5000, 0, 0, 0, 5000] },
    children: [
      {
        geometricError: 0,
        refine: "REPLACE",
        boundingVolume: {
          box: [0, 0, PRIMITIVES / 2, 1, 0, 0, 0, 10, 0, 0, 0, PRIMITIVES],
        },
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R, 0, 50, 1],
        content: { uri: "tile.glb" },
      },
    ],
  },
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Answers the next pick pass with `slot` at a depth in front of the camera. */
function answerPicks(engine: Engine, view: View, slot: number): () => void {
  const picks = engine.raster.picks;
  const push = picks.push;
  picks.push = (...items) => {
    for (const item of items) {
      const words = new Uint32Array(4);
      words[0] = slot;
      new Float32Array(words.buffer)[1] = Math.fround(view.camera.near / 50);
      item.readback = {
        mapAsync: () => Promise.resolve(),
        getMappedRange: () => words.buffer.slice(0),
        unmap: () => {},
        destroy: () => {},
      } as unknown as GPUBuffer;
    }
    return push.apply(picks, items);
  };
  return () => {
    picks.push = push;
  };
}

describe("a pick on many primitives that each declare the whole table", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    // Spies on the identity table's prototype go, even when a test fails.
    vi.restoreAllMocks();
  });

  it("resolves the hit's named key in bounded work", async () => {
    // Keys computed, counted: past twice the primitives it throws, so the
    // old cost (primitives × rows) fails here at once, not by a timeout.
    const proto = IdentityTable.prototype as unknown as {
      idOf: (...args: unknown[]) => unknown;
    };
    const idOf = proto.idOf;
    let keyed = 0;
    const counted = vi.spyOn(proto, "idOf").mockImplementation(function (
      this: unknown,
      ...args: unknown[]
    ) {
      if (++keyed > 2 * PRIMITIVES) {
        throw new Error(`more than ${2 * PRIMITIVES} keys computed`);
      }
      return idOf.apply(this, args);
    });
    const engine = await fakeEngine();
    vi.spyOn(engine, "loadGltf").mockImplementation(async () =>
      manyPrimitives(),
    );
    vi.stubGlobal("fetch", async (input: string | URL) =>
      String(input) === URL_
        ? new Response(JSON.stringify(tilesetJson), {
            headers: { "Content-Type": "application/json" },
          })
        : new Response("not found", { status: 404 }),
    );
    const world: World = engine.createWorld({ maxDraws: PRIMITIVES + 8 });
    const tileset = await engine.loadTileset(URL_);
    world.add(tileset, {
      id: "site",
      identity: { scope: "global", property: "PartKey" },
    });
    const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
    view.camera.position.set([R + 2, 0, 0]);
    view.camera.direction.set([0, 0, 1]);
    view.camera.orient(Float64Array.of(1, 0, 0));
    view.camera.version++;
    for (let i = 0; i < 200 && tileset.stats.loaded === 0; i++) {
      engine.renderFrame();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    expect(tileset.stats).toMatchObject({ loaded: 1 });
    const draws = tileset.root.children[0]!.placement!.draws;
    expect(draws).toHaveLength(PRIMITIVES);
    // Primitive k draws row k: its word is its draw's first ID plus k.
    const k = 1311;
    const slot = world.scene.drawFeatureFirst[draws[k]!.index]! + k;
    const restore = answerPicks(engine, view, slot);
    const before = keyed;
    const picked = view.pick(32, 24);
    for (let i = 0; i < 3; i++) {
      engine.renderFrame();
      await settle();
    }
    restore();
    const pick = (await picked)!;
    expect(pick.key).toMatchObject({
      kind: "named",
      name: String(partKey(k)),
    });
    expect(pick.scope).toBe("global");
    // The pick computed its one hit's identity, never a table.
    expect(keyed - before).toBe(1);
    // The index, as `identify` builds it: one key per drawn feature.
    world.identities.flush();
    expect(keyed).toBe(before + PRIMITIVES);
    expect(world.identity.identify(pick.id)!.draw?.index).toBe(draws[k]!.index);
    expect(keyed).toBe(before + PRIMITIVES);
    counted.mockRestore();
    engine.removeView(view);
    engine.removeTileset(tileset);
  }, 30_000);

  it("keeps an instanced draw of a mesh with sparse locals dense", async () => {
    const engine = await fakeEngine();
    const world = engine.createWorld({ maxDraws: 8 });
    // The mesh's vertices draw row 5 of 100; its instances name rows 0 and 9.
    const mesh = world.addMesh({
      positions: new Float32Array([0, -1, 0, 0, 1, 0, 0, 0, 1]),
      normals: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
      indices: new Uint32Array([0, 1, 2]),
      featureIds: Uint32Array.of(5, 5, 5),
      featureCount: 100,
    });
    const matrices = new Float64Array(32);
    matrices.set(m4.mat4(), 0);
    matrices.set(m4.mat4(), 16);
    const instanced = world.addDraw({
      mesh,
      id: "instanced",
      instances: { matrices, featureIds: Uint32Array.of(0, 9) },
    });
    const plain = world.addDraw({ mesh, id: "plain" });
    // The index holds the rows each draw draws: the instances' rows keep
    // the instanced draw dense; the plain draw has its vertices' row alone.
    // A hit on any row still names it (`World.identityAt`).
    const indexed = (d: typeof plain, local: number) =>
      world.identity.identify(world.identityAt(d.index, local)!.id)?.draw
        ?.index;
    for (const local of [0, 5, 9]) {
      expect(indexed(instanced, local)).toBe(instanced.index);
    }
    expect(indexed(plain, 5)).toBe(plain.index);
    expect(indexed(plain, 9)).toBeUndefined();
    expect(world.identityAt(plain.index, 9)).toMatchObject({ local: 9 });
    engine.destroy();
  });
});

describe("featureLocals", () => {
  it("lists the locals few vertices use, ascending, once each", () => {
    // Fewer vertices than an eighth of the table: sorted.
    expect(featureLocals(Uint32Array.of(9, 3, 9, 3, 3), 1000)).toEqual(
      Uint32Array.of(3, 9),
    );
    // More vertices: marked. IDs past the table and null ones are left out.
    const ids = new Uint32Array(200).fill(7);
    ids[5] = 2;
    ids[6] = 0xffffffff;
    ids[7] = 300;
    expect(featureLocals(ids, 100)).toEqual(Uint32Array.of(2, 7));
  });

  it("lists them however many vertices there are", () => {
    // Many more vertices than rows, drawing one of two: sparse still.
    expect(featureLocals(new Uint32Array(16).fill(1), 2)).toEqual(
      Uint32Array.of(1),
    );
  });

  it("gives undefined when the vertices use every local, or there is one", () => {
    expect(featureLocals(Uint32Array.of(0, 1, 2, 1), 3)).toBeUndefined();
    expect(featureLocals(new Uint32Array(64).fill(0), 1)).toBeUndefined();
    expect(featureLocals(Uint32Array.of(0), 1)).toBeUndefined();
  });
});
