// The Viewer's World capacities come from the engine's defaults and the
// device's limits, not from numbers of its own, and a capacity the app asked
// for that the device can't give is reported as a limit notice
// (docs/superpowers/plans/2026-11-13-engine-profiles.md, questions 1 and 6).
// A real Viewer over a fake DOM and the fake device of test/fakeGpu.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { Viewer } from "../packages/ui/src/Viewer.ts";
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

const BARE = {
  globe: false,
  imagery: false,
  credits: false,
  timeControls: false,
  warningNotice: false,
  stars: false,
  moon: false,
  cityLights: false,
} as const;

/** The spec's smallest device: bindings of 128 MiB hold 1.6 million draw items. */
const SMALL = { maxStorageBufferBindingSize: 128 * 2 ** 20 };

/** The capacity notices (a fake device raises others, about its look). */
const capacityNotices = (e: Engine) =>
  e.errors.filter(
    (x) => x.kind === "support" && x.notice?.feature?.startsWith("world."),
  );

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

async function make(
  limits: Record<string, number>,
  options: { maxInstances?: number } = {},
): Promise<{ engine: Engine; viewer: Viewer }> {
  engine = await fakeEngine(limits);
  const { Viewer } = await import("../packages/ui/src/Viewer.ts");
  viewer = await Viewer.create(element() as HTMLElement, {
    engine,
    ...BARE,
    ...options,
  });
  return { engine, viewer };
}

describe("the Viewer's world capacities", () => {
  it("are the engine's defaults, not smaller numbers of the Viewer's own", async () => {
    const { engine: e, viewer: v } = await make({
      maxStorageBufferBindingSize: 2 ** 31 - 1,
      maxBufferSize: 2 ** 32,
    });
    const reference = e.createWorld();
    const memory = v.world.memory;
    expect(memory.draws.capacity).toBe(reference.memory.draws.capacity);
    expect(memory.materials.capacity).toBe(reference.memory.materials.capacity);
    expect(memory.vertexBytes.capacity).toBe(
      reference.memory.vertexBytes.capacity,
    );
    expect(memory.indexBytes.capacity).toBe(
      reference.memory.indexBytes.capacity,
    );
    expect(memory.draws.capacity).toBeGreaterThan(1 << 16);
    expect(capacityNotices(e)).toEqual([]);
  });

  it("follow the device's limits down, and an app's request the device can't give is reported once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { engine: e, viewer: v } = await make(SMALL, {
      maxInstances: 1 << 22,
    });
    const asked = 1 << 22;
    const given = v.world.memory.instances.capacity;
    expect(given).toBeLessThan(asked);
    const notices = capacityNotices(e);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.notice).toMatchObject({
      kind: "limited",
      feature: "world.maxInstances",
      asked: String(asked),
      given: String(given),
      rule: "world.storageBinding",
    });
    // A limit warns, as a notice that limits does.
    expect(
      warn.mock.calls.filter((c) =>
        String(c[0]).includes("world.maxInstances"),
      ),
    ).toHaveLength(1);
    warn.mockRestore();
  });

  it("a request within the device's limits raises nothing", async () => {
    const { engine: e, viewer: v } = await make(SMALL, { maxInstances: 1024 });
    expect(v.world.memory.instances.capacity).toBe(1024);
    expect(capacityNotices(e)).toEqual([]);
  });
});
