// Engine.create compiles its pipelines in one concurrent round (CS-764):
// the atmosphere's, the sky's and the render context's are all asked for
// before any of them has finished, and only what uses another's result
// waits: the four translucency-list pipelines wait on the sample-rate
// probe. On a fake device whose pipeline compiles are held until released.
// Node only.
import { afterEach, describe, expect, it } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
  personas,
} from "./fakeGpu.ts";

type Compile = (descriptor: { label?: string }) => Promise<unknown>;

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

/**
 * A fake device whose pipeline compiles wait for `release`, which lets those
 * whose label passes `only` through (all, without it). `asked` lists their
 * labels in the order they were asked for.
 */
function heldDevice(options: { failing?: string; probeRuns?: number } = {}) {
  const device = fakeDevice(personas["m2-chrome"].limits);
  const asked: string[] = [];
  const descriptors = new Map<string, GPURenderPipelineDescriptor>();
  if (options.probeRuns !== undefined) {
    // The probe's readback holds this many runs: 64 (8 x 8 pixels, one run
    // each) answers "once a pixel"; the fake's zeros answer "per sample".
    const runs = options.probeRuns;
    const create = device.createBuffer.bind(device);
    device.createBuffer = (d) => {
      const buffer = create(d);
      if (
        d.label === "sample-rate probe" &&
        d.usage & GPUBufferUsage.MAP_READ
      ) {
        const view = new ArrayBuffer(4);
        new Uint32Array(view)[0] = runs;
        (
          buffer as unknown as { getMappedRange: () => ArrayBuffer }
        ).getMappedRange = () => view;
      }
      return buffer;
    };
  }
  const held: { label: string; go: () => void }[] = [];
  let open = false;
  const wrap = (
    name: "createRenderPipelineAsync" | "createComputePipelineAsync",
  ) => {
    const device_ = device as unknown as Record<string, Compile>;
    const original = device_[name]!.bind(device);
    device_[name] = (descriptor) => {
      const label = descriptor.label ?? "";
      asked.push(label);
      descriptors.set(label, descriptor as GPURenderPipelineDescriptor);
      if (label === options.failing) {
        return Promise.reject(new Error("fake compile failure"));
      }
      if (open) {
        return original(descriptor);
      }
      return new Promise((resolve) => {
        held.push({ label, go: () => resolve(original(descriptor)) });
      });
    };
  };
  wrap("createRenderPipelineAsync");
  wrap("createComputePipelineAsync");
  return {
    device,
    asked,
    descriptors,
    release(only?: (label: string) => boolean) {
      for (const entry of held.splice(0)) {
        if (!only || only(entry.label)) {
          entry.go();
        } else {
          held.push(entry);
        }
      }
    },
    releaseAll() {
      open = true;
      this.release();
    },
  };
}

describe("Engine.create's pipeline round", () => {
  it("asks for every round's pipelines before one has finished, and holds only the probe's", async () => {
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
    ]) {
      expect(held.asked, label).toContain(label);
    }
    // Only the translucency lists take their entry point from the probe.
    expect(held.asked).not.toContain("translucent.list");
    expect(held.asked).not.toContain("translucent.list.patch.doubleSided");
    expect(held.asked).toContain("translucent.moments");

    // The probe's answer comes: those four are asked for, the rest still wait.
    held.release((label) => label === "sample-rate probe");
    await settle();
    for (const label of [
      "translucent.list",
      "translucent.list.doubleSided",
      "translucent.list.patch",
      "translucent.list.patch.doubleSided",
    ]) {
      expect(held.asked, label).toContain(label);
    }
    expect(done).toBe(false);

    held.releaseAll();
    await creating;
    expect(done).toBe(true);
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
