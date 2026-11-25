// The df64 center pass in the world's routes (CS-955): a route whose draw
// count crosses `GPU_MIN_DRAWS` (16) keeps its accuracy unless the pass has
// shown, by the device's self-test, that it keeps its stated bound. On the
// fake device the self-test reads back nothing the pass wrote, so it fails:
// the 16th draw changes nothing, every record is the CPU's float64 one, and
// the device's facts and support report say why. With the path set to the
// pass, the same change goes to the compute pass. The pass's own numbers on a
// GPU are the Lab's (`dyno lab irWgsl`, the "center pass" rows), which hold
// its records against the CPU's for the same draws.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createFrameCatalog } from "../packages/frames/src/catalog.ts";
import { verticalExaggeration } from "../packages/core/src/georeference/heightCurvilinearMaps.ts";
import { createFramesResolver } from "../packages/frames/src/resolver.ts";
import { curvilinearFrame } from "../packages/frames/src/curvilinearFrame.ts";
import { routeBlockRows } from "../packages/core/src/scene/routeVariant.ts";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import {
  PLACEMENT_WORD,
  RECORD_WORDS,
} from "../packages/core/src/render/layout.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import type { DrawHandle } from "../packages/core/src/scene/world/types.ts";
import { describePaths, paths } from "../packages/core/src/profile/paths.ts";
import { personas } from "../packages/core/src/profile/personas.ts";
import { fakeEngine } from "./fakeGpu.ts";
import { syntheticFrameData } from "./syntheticFrames.ts";

const R = 6_378_137;
let engine: Engine;
const worlds: World[] = [];
const views: View[] = [];

beforeAll(async () => {
  engine = await fakeEngine();
});

afterEach(() => {
  for (const view of views.splice(0)) {
    engine.removeView(view);
  }
  for (const world of worlds.splice(0)) {
    engine.removeWorld(world);
  }
});

/** A draw `k` 100 m apart along the equator's tangent, 1 km up. */
const at = (k: number) =>
  Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R + 1000, 100 * k, 0, 1);

/** `count` draws under an exaggerated Earth: a route with dynamic parameters (`baseHeight`). */
async function setup(count: number) {
  const world = engine.createWorld({ maxDraws: 32 });
  worlds.push(world);
  const catalog = createFrameCatalog({ data: syntheticFrameData() });
  const curvilinearMap = verticalExaggeration({ factor: 10 });
  const itrf = catalog.get("ITRF");
  const frame = curvilinearFrame("x", itrf, curvilinearMap);
  catalog.add(frame);
  const resolver = createFramesResolver(catalog);
  const earth = world.bodyAnchor(EARTH);
  resolver.bindAnchor(earth, frame);
  engine.cameras.setResolver(world, resolver);
  const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  views.push(view);
  engine.cameras.setRig(view, {
    position: { frame: itrf },
    orientation: { kind: "free" },
  });
  const mesh = world.addMesh(createBox());
  const draws: DrawHandle[] = [];
  for (let k = 0; k < count; k++) {
    const transform = world.addTransform(at(k), earth);
    draws.push(world.addDraw({ mesh, transform }));
  }
  const step = () => {
    engine.cameras.update();
    world.curvilinearMaps.frame(
      [{ id: engine.scene.viewIds.get(view)!, routes: view.anchorRoutes() }],
      Infinity,
      (m) => {
        throw new Error(m);
      },
    );
  };
  // Cesium IR loads and the route's pipelines are made asynchronously: tick
  // until no draw waits (a loaded machine takes more than a few ticks).
  const settle = async () => {
    for (let i = 0; i < 3 || world.curvilinearMaps.routes.pending; i++) {
      if (i > 400) {
        throw new Error("the routes didn't settle");
      }
      step();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    step();
  };
  await settle();
  return { world, view, draws, curvilinearMap, settle };
}

/** The draw's block in the placements buffer, as floats. */
function blockOf(world: World, draw: DrawHandle): number[] {
  const row =
    world.draws.recordsU32[draw.index * RECORD_WORDS + PLACEMENT_WORD]!;
  const anchor = world.curvilinearMaps.routes.routeOf(draw.index)!;
  const rows = routeBlockRows(anchor.compiled);
  return Array.from(world.raster.placementTable.rowWords(row, rows).f32);
}

describe("the df64 center pass in the world's routes", () => {
  it("keeps a route's records the CPU's when its draw count crosses 16 and the self-test fails", async () => {
    const check = vi.spyOn(
      engine.ctx as Required<Engine["ctx"]>,
      "checkRouteCenters",
    );
    const few = await setup(15);
    const many = await setup(16);
    const anchor = many.world.curvilinearMaps.routes.routeOf(
      many.draws[0]!.index,
    )!;
    expect(anchor.compiled.dynamicParams.length).toBeGreaterThan(0);
    expect(anchor.compiled.centerConstantsWgsl).toBeDefined();
    const before = blockOf(many.world, many.draws[0]!);
    few.curvilinearMap.baseHeight = 400;
    many.curvilinearMap.baseHeight = 400;
    await few.settle();
    await many.settle();
    // The 16th draw started the self-test; it failed, and nothing went to the pass.
    // The test is built after a dynamic import of the transform side.
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    await check.mock.results[0]!.value;
    expect(engine.ctx.paths.routeCenters).toBe("cpu-float64");
    expect(anchor.gpuStale).toBe(false);
    // Remade, by the CPU: the same draws' records are the same with 15 draws and with 16.
    expect(blockOf(many.world, many.draws[0]!)).not.toEqual(before);
    for (let k = 0; k < 15; k++) {
      expect(blockOf(many.world, many.draws[k]!), `draw ${k}`).toEqual(
        blockOf(few.world, few.draws[k]!),
      );
    }
    // The device report says why.
    expect(engine.gpu.facts.probes.df64CenterPass).toBe(false);
    expect(many.view.support.paths).toContainEqual(
      expect.stringMatching(/^routeCenters: cpu-float64 \(/),
    );
    check.mockRestore();
  });

  it("sends the change to the pass where the path is the pass's", async () => {
    const paths = engine.ctx.paths;
    engine.ctx.paths = { ...paths, routeCenters: "gpu-df64" };
    try {
      const many = await setup(16);
      const anchor = many.world.curvilinearMaps.routes.routeOf(
        many.draws[0]!.index,
      )!;
      const before = blockOf(many.world, many.draws[0]!);
      many.curvilinearMap.baseHeight = 400;
      await many.settle();
      // The pass remakes them in the tick's compute pass: the CPU didn't.
      expect(anchor.gpuStale).toBe(true);
      expect(blockOf(many.world, many.draws[0]!)).toEqual(before);
    } finally {
      engine.ctx.paths = paths;
    }
  });

  it("keeps fewer than 16 draws on the CPU, without the self-test", async () => {
    const check = vi.spyOn(
      engine.ctx as Required<Engine["ctx"]>,
      "checkRouteCenters",
    );
    const few = await setup(15);
    few.curvilinearMap.baseHeight = 250;
    await few.settle();
    expect(check).not.toHaveBeenCalled();
    check.mockRestore();
  });
});

describe("the routeCenters path", () => {
  const facts = personas["m2-chrome"];
  const with_ = (df64CenterPass: boolean | "unknown") => ({
    ...facts,
    probes: { ...facts.probes, df64CenterPass },
  });

  it("takes the pass only where the self-test kept the bound", () => {
    expect(paths(with_(true)).routeCenters).toBe("gpu-df64");
    expect(paths(with_(false)).routeCenters).toBe("cpu-float64");
    expect(paths(with_("unknown")).routeCenters).toBe("cpu-float64");
  });

  it("says why in the support report's paths", () => {
    expect(describePaths(with_(false))).toContainEqual(
      expect.stringMatching(
        /^routeCenters: cpu-float64 \(.*more than its stated 10⁻⁷ m at the Earth's surface/,
      ),
    );
    expect(describePaths(with_(true))).toContainEqual(
      expect.stringMatching(/^routeCenters: gpu-df64 \(/),
    );
  });
});
