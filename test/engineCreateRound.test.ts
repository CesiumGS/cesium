// Engine.create compiles what a first frame draws with in one concurrent
// round (CS-764): the atmosphere's, the sky's and the render context's are
// all asked for before any of them has finished. The rest, the later round
// (CS-1711, test/engineCreateLater.test.ts; CS-1720's kernels,
// test/engineCreateKernels.test.ts), is armed once that round is made and
// starts when the content workers answer, among them the four
// translucency-list pipelines that take their entry point from the
// sample-rate probe. On a fake device whose pipeline compiles are held until
// released. Node only.
import { afterEach, describe, expect, it } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  heldDevice,
  installFakeNavigator,
  installGpuGlobals,
  personas,
} from "./fakeGpu.ts";

let made: Engine | undefined;
afterEach(() => {
  made?.destroy();
  made = undefined;
});

/** Lets every promise chain that can move, move: the fake device answers at once. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe("Engine.create's pipeline round", () => {
  it("asks for the first round's pipelines before one has finished, and the later round's only after it", async () => {
    installGpuGlobals();
    const held = heldDevice();
    installFakeNavigator(held.device, personas["m2-chrome"]);
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    let done = false;
    const creating = Engine.create({ warnings: false }).then((engine) => {
      done = true;
      made = engine;
      engine.stop();
    });
    await settle();
    // Nothing has finished, and the atmosphere's, the sky's and the render
    // context's pipelines are all asked for already.
    expect(done).toBe(false);
    for (const label of [
      "sample-rate probe",
      "atmosphere.transmittanceLut",
      "sky.skyStarsFragment",
      "sky.starCull",
      "cull.records",
      "present",
      "ibl.brdf",
      "mipgen.rgba8unorm",
      "opaque",
      "depth.masked",
      "shadow.doubleSided",
      "pick",
    ]) {
      expect(held.asked, label).toContain(label);
    }
    // The later round waits for the first: translucency, and the kinds a
    // first frame doesn't have; and the kernels of features a first frame
    // doesn't show (CS-1720).
    const later = [
      "translucent.list",
      "translucent.list.patch.doubleSided",
      "translucent.moments",
      "opaque.lines",
      "opaque.points",
      "opaque.instanced",
      "opaque.patch",
      "pick.patch.trimmed",
      "pickDomain.gather",
      "ao.trace",
      "fxaa",
      "overlay",
      "raycast",
      "cull.points",
      "dice.patches",
      "splats",
      "composite.exact",
      "translucent.sort",
      "cull.cullRecordsOccluded",
      "hzb.level0",
      "occlusionQuery",
    ];
    for (const label of later) {
      expect(held.asked, label).not.toContain(label);
    }

    // The probe's answer comes: the later round still waits for the rest.
    held.release((label) => label === "sample-rate probe");
    await settle();
    expect(held.asked).not.toContain("translucent.list");
    expect(done).toBe(false);

    held.releaseAll();
    await creating;
    expect(done).toBe(true);
    // Made, and not asked for yet: the round waits for the content workers.
    await settle();
    for (const label of later) {
      expect(held.asked, label).not.toContain(label);
    }
    made!.ctx.pipelines.startLater();
    await settle();
    // Asked for once the round starts.
    for (const label of later) {
      expect(held.asked, label).toContain(label);
    }
  });

  it("rejects with the described error when one compile fails mid-round, and nothing is left unhandled", async () => {
    installGpuGlobals();
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const held = heldDevice({ failing: "sky.starCull" });
      installFakeNavigator(held.device, personas["m2-chrome"]);
      const { Engine } = await import("../packages/core/src/scene/Engine.ts");
      const creating = Engine.create({ warnings: false });
      const outcome = creating.then(
        () => undefined,
        (error: unknown) => error,
      );
      await settle();
      // The rest of the round is still held; let it finish and be dropped.
      held.releaseAll();
      const error = await outcome;
      await settle();
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(
        'compute pipeline "sky.starCull" failed',
      );
      expect((error as Error).message).toContain("fake compile failure");
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it.each([
    ["once a pixel", 64, "fsList", "fsPatchList"],
    ["per sample", 0, "fsListSamples", "fsPatchListSamples"],
  ])(
    "takes the translucency lists' fragment entry point from the probe (%s)",
    async (_name, runs, entryPoint, patchEntryPoint) => {
      installGpuGlobals();
      const held = heldDevice({ probeRuns: runs });
      installFakeNavigator(held.device, personas["m2-chrome"]);
      const { Engine } = await import("../packages/core/src/scene/Engine.ts");
      held.releaseAll();
      made = await Engine.create({ warnings: false });
      made.stop();
      made.ctx.pipelines.startLater();
      await made.ctx.pipelines.laterSettled();
      const expected = {
        "translucent.list": entryPoint,
        "translucent.list.doubleSided": entryPoint,
        "translucent.list.patch": patchEntryPoint,
        "translucent.list.patch.doubleSided": patchEntryPoint,
      };
      for (const [label, want] of Object.entries(expected)) {
        expect(held.descriptors.get(label)?.fragment?.entryPoint, label).toBe(
          want,
        );
      }
    },
  );
});
