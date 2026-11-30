// The bare engine keeps shadows and ambient occlusion off, and the profile
// catalog says so (CS-1246 B); the Viewer turns both on for itself. A real
// Viewer over a fake DOM and the fake device of test/fakeGpu.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG } from "../packages/core/src/profile/catalog.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { Viewer } from "../packages/ui/src/Viewer.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { fakeDevice, fakeEngine } from "./fakeGpu.ts";

function element(): unknown {
  const device = fakeDevice({});
  const el = {
    style: {},
    dataset: {},
    width: 300,
    height: 150,
    clientWidth: 300,
    clientHeight: 150,
    append: () => {},
    remove: () => {},
    addEventListener: () => {},
    getContext: () => ({
      configure: () => {},
      unconfigure: () => {},
      getCurrentTexture: () =>
        device.createTexture({
          size: [el.width, el.height],
          format: "bgra8unorm",
          usage: 0x10,
        }),
    }),
    getBoundingClientRect: () =>
      ({ left: 0, top: 0, width: 300, height: 150 }) as DOMRect,
  };
  return el;
}

let engine: Engine | undefined;
let viewer: Viewer | undefined;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal("document", { createElement: () => element() });
  vi.stubGlobal("getComputedStyle", () => ({ position: "relative" }));
  vi.stubGlobal("devicePixelRatio", 1);
});
afterEach(() => {
  viewer?.destroy();
  engine?.stop();
  viewer = engine = undefined;
  vi.unstubAllGlobals();
});

describe("the default look", () => {
  it("the catalog and a bare engine's view keep shadows and ambient occlusion off", async () => {
    engine = await fakeEngine();
    const view = engine.addView({
      target: new OffscreenTarget(64, 64),
      world: engine.createWorld(),
    });
    expect(view.shadows).toBe(false);
    expect(view.ambientOcclusion).toBe(false);
    expect(CATALOG.shadows.defaultLook).toBe(false);
    expect(CATALOG.ambientOcclusion.defaultLook).toBe(false);
    expect(view.effective.features["shadows"]).toMatchObject({ asked: false });
    expect(view.effective.features["ambientOcclusion"]).toMatchObject({
      asked: false,
    });
  });

  it("the Viewer turns both on for itself, and its options turn them off", async () => {
    engine = await fakeEngine();
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const bare = {
      engine,
      globe: false,
      imagery: false,
      credits: false,
      timeControls: false,
      warningNotice: false,
      stars: false,
      moon: false,
      cityLights: false,
    } as const;
    viewer = await Viewer.create(element() as HTMLElement, bare);
    expect(viewer.view.shadows).toBe(true);
    expect(viewer.view.ambientOcclusion).toBe(true);
    viewer.destroy();
    viewer = await Viewer.create(element() as HTMLElement, {
      ...bare,
      shadows: false,
      ambientOcclusion: false,
    });
    expect(viewer.view.shadows).toBe(false);
    expect(viewer.view.ambientOcclusion).toBe(false);
  });
});
