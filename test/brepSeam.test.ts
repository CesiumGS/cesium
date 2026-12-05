// The world's b-rep draw path behind its seam (CS-1709,
// `packages/core/src/scene/world/brepSeam.ts`). `test/coreEntryModules.test.ts`
// reads the import graph; this runs the seam, each test in a fresh module
// graph, so the draw path starts out not loaded.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrepForm } from "../packages/core/src/brep/form.ts";
import { fakeEngine } from "./fakeGpu.ts";

const SEAM = "../packages/core/src/scene/world/brepSeam.ts";
const OPTIONS = { maxDraws: 64, vertexBytes: 1 << 20, indexBytes: 1 << 20 };

describe("the world's b-rep draw path seam", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("starts with the draw path not loaded, and World.addBrep says how to load it", async () => {
    const engine = await fakeEngine();
    const world = engine.createWorld(OPTIONS);
    const seam = (await import(
      SEAM
    )) as typeof import("../packages/core/src/scene/world/brepSeam.ts");
    expect(seam.brepDrawPath()).toBeUndefined();
    expect(() => world.addBrep({} as BrepForm)).toThrow(
      /World\.addBrep: the b-rep draw path isn't loaded\. It loads with the b-rep entry .*@cesium\/core\/brep/,
    );
    engine.destroy();
  });

  it("loads on demand, and World.addBrep and removeBrep draw through it", async () => {
    const engine = await fakeEngine();
    const world = engine.createWorld(OPTIONS);
    const seam = (await import(
      SEAM
    )) as typeof import("../packages/core/src/scene/world/brepSeam.ts");
    const [first, second] = await Promise.all([
      seam.loadBrepDrawPath(),
      seam.loadBrepDrawPath(),
    ]);
    expect(first).toBe(second);
    expect(seam.brepDrawPath()).toBe(first);
    const { boxBrep } = await import("./brepFixtures.ts");
    const brep = world.addBrep(boxBrep());
    expect(brep.gpuFaces.length).toBe(6);
    expect(brep.patches).toBeDefined();
    world.removeBrep(brep);
    engine.destroy();
  });

  it("is installed by the b-rep subsystem, which a page that has forms imports", async () => {
    const seam = (await import(
      SEAM
    )) as typeof import("../packages/core/src/scene/world/brepSeam.ts");
    expect(seam.brepDrawPath()).toBeUndefined();
    await import("../packages/core/src/brep/index.ts");
    expect(seam.brepDrawPath()).toBeDefined();
  });

  it("is installed by the caps, which draw b-reps of their own", async () => {
    const seam = (await import(
      SEAM
    )) as typeof import("../packages/core/src/scene/world/brepSeam.ts");
    await import("../packages/core/src/scene/world/caps.ts");
    expect(seam.brepDrawPath()).toBeDefined();
  });

  it("is not installed by the builder, which the workers use", async () => {
    const seam = (await import(
      SEAM
    )) as typeof import("../packages/core/src/scene/world/brepSeam.ts");
    await import("../packages/core/src/brep/build.ts");
    expect(seam.brepDrawPath()).toBeUndefined();
  });
});
