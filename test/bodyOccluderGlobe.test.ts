// The globe's body occluder on the engine's job system (globe/Globe.ts,
// globe/bodyOccluder.ts): its walk is a slice job of the engine's apply
// phase, a result wakes the engine's loop, a failure goes to the engine's
// errors, and destroying the globe ends its walks.
import { describe, expect, it, vi } from "vitest";
import { BodyOccluder } from "../packages/core/src/globe/bodyOccluder.ts";
import { fakeEngine } from "./fakeGpu.ts";

interface Wired {
  jobs?: unknown;
  floor?: { min: number; max: number };
  wake?: () => void;
  report?: (error: unknown) => void;
}

describe("the globe's occluder on the engine's jobs", () => {
  it("walks on the engine's apply phase, wakes its loop, reports to its errors, and stops with the globe", async () => {
    const engine = await fakeEngine();
    const world = engine.createWorld();
    const globe = engine.addEllipsoid(world);
    const occluder = world
      .occluders(globe.anchor)
      .find((o): o is BodyOccluder => o instanceof BodyOccluder)!;
    expect(occluder).toBeDefined();
    const options = (occluder as unknown as { options: Wired }).options;
    expect(options.jobs).toBe(engine.scene.workers.jobs);
    // The ellipsoid's flat tiles: the floor is the ellipsoid itself.
    expect(options.floor).toEqual({ min: 0, max: 0 });

    const wake = vi.spyOn(engine, "wake");
    options.wake!();
    expect(wake).toHaveBeenCalledTimes(1);

    options.report!(new TypeError("bad heights"));
    expect(engine.errors.map((e) => [e.kind, e.message])).toContainEqual([
      "frame",
      "the horizon occluder's walk threw: bad heights",
    ]);

    const dispose = vi.spyOn(occluder, "dispose");
    globe.destroy();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(world.occluders(globe.anchor)).not.toContain(occluder);
    engine.destroy();
  });
});
