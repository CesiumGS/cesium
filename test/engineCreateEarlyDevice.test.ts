// Engine.create asks for the adapter and the device as it starts, beside the
// device choice's probe, not after it (CS-1712): the request begins while the
// probe's own adapter request is still unanswered. Behavior is the same as
// before: a failed request still rejects create with the same error, and a
// request nothing uses (WebGL 2 chosen, the choice thrown) is destroyed.
// On a fake device. Node only.
import { afterEach, describe, expect, it } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
  personas,
} from "./fakeGpu.ts";

import { mayChooseWebgpu } from "../packages/core/src/scene/deviceChoice.ts";

let made: Engine | undefined;
afterEach(() => {
  made?.destroy();
  made = undefined;
});

/** Lets every promise chain that can move, move. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * The fake navigator, with every `requestAdapter` call recorded (its
 * options) and answered only when `release` is called, so a test sees what
 * was asked for while the probe's answer is outstanding.
 */
function heldAdapters(adapterFails = false) {
  const device = fakeDevice(personas["m2-chrome"].limits);
  installFakeNavigator(device, personas["m2-chrome"]);
  const gpu = (
    globalThis.navigator as unknown as {
      gpu: {
        requestAdapter: (o?: GPURequestAdapterOptions) => Promise<unknown>;
      };
    }
  ).gpu;
  const answer = gpu.requestAdapter.bind(gpu);
  const asked: (GPURequestAdapterOptions | undefined)[] = [];
  const waiting: (() => void)[] = [];
  let open = false;
  gpu.requestAdapter = (options) => {
    asked.push(options);
    if (open) {
      return answer();
    }
    return new Promise((resolve, reject) => {
      waiting.push(() =>
        adapterFails
          ? reject(new Error("fake adapter failure"))
          : resolve(answer()),
      );
    });
  };
  const destroyed: GPUDevice[] = [];
  const destroy = device.destroy.bind(device);
  device.destroy = () => {
    destroyed.push(device);
    destroy();
  };
  return {
    asked,
    destroyed,
    release() {
      open = true;
      for (const go of waiting.splice(0)) {
        go();
      }
    },
  };
}

describe("Engine.create's device request", () => {
  it("asks for the adapter again with the engine's options while the probe's answer is outstanding", async () => {
    installGpuGlobals();
    const held = heldAdapters();
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const creating = Engine.create({ warnings: false }).then((engine) => {
      made = engine;
      engine.stop();
    });
    await settle();
    // Both adapter requests are out before either is answered: the probe's
    // (no options) and the device's (the engine's power preference).
    expect(held.asked).toEqual([
      { powerPreference: "high-performance" },
      undefined,
    ]);
    held.release();
    await creating;
    expect(made?.choice.renderer).toBe("webgpu");
    // No third request: the one device is the engine's.
    expect(held.asked).toHaveLength(2);
    expect(held.destroyed).toEqual([]);
  });

  it("rejects with the same error when the request fails and the probe passed", async () => {
    installGpuGlobals();
    installFakeNavigator(
      fakeDevice(personas["m2-chrome"].limits),
      personas["m2-chrome"],
    );
    const gpu = (
      globalThis.navigator as unknown as {
        gpu: {
          requestAdapter: (o?: GPURequestAdapterOptions) => Promise<unknown>;
        };
      }
    ).gpu;
    const adapter = await gpu.requestAdapter();
    // The probe sees an adapter; the device's request finds none.
    gpu.requestAdapter = (options) =>
      Promise.resolve(options === undefined ? adapter : null);
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    await expect(Engine.create({ warnings: false })).rejects.toThrow(
      "No WebGPU adapter is available.",
    );
  });

  it("asks for no device where WebGL 2 is asked for", async () => {
    installGpuGlobals();
    const held = heldAdapters();
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    // WebGL 2 isn't there in Node: create rejects, naming that.
    await expect(
      Engine.create({ renderer: "webgl2", warnings: false }),
    ).rejects.toThrow(/WebGL 2 lacks/);
    expect(held.asked).toEqual([]);
  });

  it("destroys a device the choice didn't use, and rejects with the choice's error", async () => {
    installGpuGlobals();
    const held = heldAdapters();
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    // Strict WebGPU with no canvas context: the probe says no, the request
    // (asked for at once) succeeds, and its device is let go.
    const original = globalThis.OffscreenCanvas;
    (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = class {
      getContext() {
        return null;
      }
    };
    try {
      const creating = Engine.create({
        renderer: "webgpu",
        warnings: false,
      });
      const failure = expect(creating).rejects.toThrow(
        /WebGPU is unavailable: no WebGPU canvas context/,
      );
      await settle();
      held.release();
      await failure;
      await settle();
      expect(held.destroyed).toHaveLength(1);
    } finally {
      (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = original;
    }
  });
});

describe("mayChooseWebgpu", () => {
  it("is true where WebGPU could be chosen, false where it can't", () => {
    expect(mayChooseWebgpu({})).toBe(true);
    expect(mayChooseWebgpu({ renderer: "auto" })).toBe(true);
    expect(mayChooseWebgpu({ renderer: "webgpu" })).toBe(true);
    expect(mayChooseWebgpu({ emulate: "m2-chrome" })).toBe(true);
    expect(mayChooseWebgpu({ renderer: "webgl2" })).toBe(false);
    expect(mayChooseWebgpu({ emulate: "webgl2-basic" })).toBe(false);
    expect(mayChooseWebgpu({ emulate: "nope" as unknown as "m2-chrome" })).toBe(
      false,
    );
  });
});
