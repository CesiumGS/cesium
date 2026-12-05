// A host's placement graph on 2.0 (CS-1518, docs/design/placement-graph.md):
// what is built today. Several contents under one transform node follow it
// when the host moves that node once; geolocation's scale sits on a node
// under a rigid site node, which is where a rig roots (a reference frame is
// rigid); and a tileset's modelMatrix scale reaches its geometric errors at
// load. CS-1752's build items add a tileset under any node (c2) and a
// run-time scale (c4, in cesium-runtime's session); the last test pins
// today's documented run-time rule (`TilesetOptions.modelMatrix`) until then.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { fakeEngine } from "./fakeGpu.ts";

const URL_SCALED = "https://tiles.test/placement-graph/tileset.json";

/** Two levels: a root with an error of 64 m and a child with 16 m. */
const TILESET = {
  asset: { version: "1.1" },
  geometricError: 128,
  root: {
    geometricError: 64,
    refine: "REPLACE",
    boundingVolume: { sphere: [0, 0, 0, 100] },
    children: [
      {
        geometricError: 16,
        refine: "REPLACE",
        boundingVolume: { sphere: [50, 0, 0, 40] },
        content: { uri: "tile.gltf" },
      },
    ],
  },
};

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

/** Column-major translation by (x, y, z). */
function translation(x: number, y: number, z: number): Float64Array {
  return m4.setTranslation(m4.mat4(), Float64Array.of(x, y, z)) as Float64Array;
}

/** A uniform scale by `s`. */
function scaling(s: number): Float64Array {
  return m4.fromScale(m4.mat4(), s, s, s) as Float64Array;
}

/** A quarter turn about z, then a translation: a site's rigid place. */
function quarterTurnAt(x: number, y: number, z: number): Float64Array {
  // prettier-ignore
  return new Float64Array([
    0, 1, 0, 0,
    -1, 0, 0, 0,
    0, 0, 1, 0,
    x, y, z, 1,
  ]);
}

function product(a: Float64Array, b: Float64Array): Float64Array {
  return m4.multiply(m4.mat4(), a, b) as Float64Array;
}

function expectClose(actual: ArrayLike<number>, expected: ArrayLike<number>) {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    // Float64 composition of Earth-radius translations: well under a micrometer.
    expect(actual[i]).toBeCloseTo(expected[i]!, 6);
  }
}

let engine: Engine;
const worlds: World[] = [];

beforeAll(async () => {
  engine = await fakeEngine();
});

afterEach(() => {
  for (const world of worlds.splice(0)) {
    engine.removeWorld(world);
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function newWorld(): World {
  const world = engine.createWorld({ maxDraws: 64 });
  worlds.push(world);
  return world;
}

describe("a host's placement graph (CS-1518)", () => {
  it("several contents under one site node follow it when the host moves it once", () => {
    const world = newWorld();
    const earth = world.bodyAnchor(EARTH);
    // The host's site, Earth-fixed under the Earth's anchor: a transform,
    // since one anchor's draws are split against its eye (precision).
    const site = world.addTransform(quarterTurnAt(6_378_137, 0, 0), earth);
    // Two contents placed in the site: a model and a bare draw, each with
    // its own place relative to the site, and a child node with a light.
    const modelLocal = translation(10, 20, 0);
    using model = engine.uploadModel(world, triangle(), { name: "pier" });
    const placement = model.place({ modelMatrix: modelLocal, parent: site });
    const drawLocal = translation(-5, 0, 2);
    const draw = world.addDraw({
      mesh: world.addMesh(createBox()),
      origin: drawLocal.subarray(12, 15),
      parent: site,
    });
    const lamp = world.addTransform(translation(0, 0, 8), site);
    world.addLight({ type: "point", transform: lamp, intensity: 1 });

    const contents = () => ({
      model: world.drawMatrix(placement.draws[0]!)!,
      draw: world.drawMatrix(draw)!,
      lamp: world.worldMatrix(lamp),
    });
    const first = world.worldMatrix(site);
    const before = contents();
    expectClose(before.draw, product(first, drawLocal));
    // The model's draw adds glTF's axis correction below its local place:
    // what it adds is the same before and after the move.
    const modelBelowSite = product(
      m4.invertAffine(m4.mat4(), first) as Float64Array,
      before.model,
    );

    // One write moves the site; every content under it follows.
    const moved = quarterTurnAt(6_378_137, 250, -40);
    world.setTransform(site, moved);
    const after = contents();
    expectClose(after.model, product(moved, modelBelowSite));
    expectClose(after.draw, product(moved, drawLocal));
    expectClose(after.lamp, product(moved, translation(0, 0, 8)));
    // All of them stay under the site's anchor.
    expect(world.drawAnchor(placement.draws[0]!)).toBe(earth);
    expect(world.drawAnchor(draw)).toBe(earth);
    expect(world.anchorOf(lamp)).toBe(earth);
  });

  it("a scale node under a rigid site node: its contents follow the similarity", () => {
    const world = newWorld();
    const anchor = world.addAnchor("site");
    // The guide's pair: a rigid site node for the site's own numbers, and
    // geolocation's small scale (1.01) on a node under it that holds the
    // contents, as a host's graph has it.
    const site = world.addTransform(translation(5, 0, 0), anchor);
    const design = world.addTransform(scaling(1.01), site);
    const local = translation(100, 0, 0);
    const draw = world.addDraw({
      mesh: world.addMesh(createBox()),
      origin: local.subarray(12, 15),
      parent: design,
    });
    expectClose(
      world.drawMatrix(draw)!,
      product(translation(5, 0, 0), product(scaling(1.01), local)),
    );
    expect(world.drawMatrix(draw)![12]).toBeCloseTo(106, 9);
    world.setTransform(design, scaling(0.99));
    expect(world.drawMatrix(draw)![12]).toBeCloseTo(104, 9);
  });

  it("a rig roots at the rigid site node and refuses the scale node under it", () => {
    const world = newWorld();
    const view = engine.addView({
      target: new OffscreenTarget(64, 64),
      world,
    });
    const anchor = world.addAnchor("site");
    const site = world.addTransform(translation(5, 0, 0), anchor);
    const design = world.addTransform(scaling(1.01), site);
    const siteFrame = world.frameOf(site, "site");
    engine.cameras.setRig(view, {
      position: { frame: siteFrame },
      orientation: { kind: "free" },
    });
    expect(engine.cameras.root(view)).toBe(siteFrame);
    // A reference frame is rigid (World.frameOf): the camera layer refuses
    // the scale node as a root, reports it, and keeps the last good one.
    const before = engine.errors.length;
    engine.cameras.setRig(view, {
      position: { frame: world.frameOf(design, "design") },
      orientation: { kind: "free" },
    });
    engine.cameras.update();
    expect(engine.cameras.root(view)).toBe(siteFrame);
    const reported = engine.errors
      .slice(before)
      .filter((e) => e.kind === "camera");
    expect(reported.map((e) => e.message).join("\n")).toMatch(
      /design.*not rigid/,
    );
  });

  describe("a tileset's modelMatrix scale and its geometric errors", () => {
    function serve() {
      vi.spyOn(engine, "loadGltf").mockImplementation(async () => triangle());
      vi.stubGlobal("fetch", async (input: string | URL) =>
        String(input) === URL_SCALED
          ? new Response(JSON.stringify(TILESET), {
              headers: { "Content-Type": "application/json" },
            })
          : new Response("not found", { status: 404 }),
      );
    }

    it("a scale given at load scales every tile's geometric error and volume", async () => {
      serve();
      const world = newWorld();
      const tileset = await engine.addTileset(world, URL_SCALED, {
        modelMatrix: scaling(2),
      });
      try {
        const root = tileset.root;
        const child = root.children[0]!;
        expect(root.geometricError).toBe(128);
        expect(child.geometricError).toBe(32);
        expect(root.volume.sphere.radius).toBeCloseTo(200, 9);
        expect(child.volume.sphere.radius).toBeCloseTo(80, 9);
      } finally {
        engine.removeTileset(tileset);
      }
    });

    it("a scale set at run time moves the volumes and keeps the load-time errors (today's rule; CS-1752 c4 changes it)", async () => {
      serve();
      const world = newWorld();
      const tileset = await engine.addTileset(world, URL_SCALED, {
        modelMatrix: scaling(2),
      });
      try {
        tileset.modelMatrix = scaling(4);
        const root = tileset.root;
        const child = root.children[0]!;
        // The volumes follow the change, so culling sees the content where it is drawn.
        expect(root.volume.sphere.radius).toBeCloseTo(400, 9);
        expect(child.volume.sphere.radius).toBeCloseTo(160, 9);
        // The errors keep the load-time scale: half of what the drawn size
        // calls for, so the tileset refines as if it were half as large.
        expect(root.geometricError).toBe(128);
        expect(child.geometricError).toBe(32);
      } finally {
        engine.removeTileset(tileset);
      }
    });
  });
});
