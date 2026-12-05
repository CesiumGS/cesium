// The Viewer's mutation members (the thread protocol's `mutation` rows for
// @cesium/ui's Viewer) on demand (CS-1775): each change that shows wakes the
// engine's loop through the engine's and its views' own setters, and draws;
// the others draw nothing, for the reason given. A real Viewer over a fake
// DOM and the fake device of test/fakeGpu.ts; requestAnimationFrame is a
// queue flushed by hand (as test/viewerFrameLoop.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { Viewer, ViewerOptions } from "../packages/ui/src/Viewer.ts";
import { loadThreadProtocol } from "./registry/threadProtocol/index.ts";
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
    removeEventListener: () => {},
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

/**
 * One member's change: `prepare` runs before the viewer settles. `draws`:
 * true, the image changes (the change wakes the loop and a tick draws);
 * false, it doesn't, and `why` says why; "wakes", the change wakes the loop
 * and `why` says where the drawing is shown.
 */
type Case = {
  readonly options?: Partial<ViewerOptions>;
  readonly prepare?: (v: Viewer) => void;
  readonly change: (v: Viewer) => void;
  readonly check?: (v: Viewer) => void;
} & (
  | { readonly draws: true }
  | { readonly draws: false | "wakes"; readonly why: string }
);

const CASES: Record<string, Case> = {
  cityLights: { change: (v) => (v.cityLights = !v.cityLights), draws: true },
  creditsShown: {
    change: (v) => (v.creditsShown = !v.creditsShown),
    draws: false,
    why: "the credits are page elements over the canvas (test/viewerCredits.test.ts), not drawn by the engine",
  },
  overview: { change: (v) => (v.overview = true), draws: true },
  policy: {
    change: (v) =>
      (v.policy = v.policy === "stepwise" ? "budgeted" : "stepwise"),
    draws: false,
    why: "the selection policy of the globe and tilesets added later",
  },
  showGlobe: {
    options: { globe: "ellipsoid" },
    change: (v) => (v.showGlobe = false),
    check: (v) => expect(v.globe!.show, "the globe's show").toBe(false),
    draws: "wakes",
    why: "the globe's own `Tileset3D.show`, which wakes the loop; the fake device loads no tiles to draw, and a loaded tileset hidden draws (test/frameLoopSleep.test.ts, \"a tileset's setting wakes it\")",
  },
  sky: {
    change: (v) => {
      // As attachSky writes it: all four assigned, then `written`.
      v.sky.icrfToFixed = [0, 1, 0, -1, 0, 0, 0, 0, 1];
      v.sky.written!();
    },
    draws: true,
  },
  split: { change: (v) => (v.split = true), draws: true },
  sunFromClock: {
    // Placed by hand, then back on the clock: the sun moves back.
    prepare: (v) => v.setSun(0, 0.3),
    change: (v) => (v.sunFromClock = true),
    draws: true,
  },
};

const { members } = await loadThreadProtocol();
const mutations = members
  .filter((row) => row.owner === "Viewer" && row.kind === "mutation")
  .map((row) => row.name)
  .sort();

describe("the Viewer's changes on demand (CS-1775)", () => {
  it("each Viewer mutation member has a case", () => {
    expect(Object.keys(CASES).sort()).toEqual(mutations);
  });

  let engine: Engine;
  let now = 0;
  let queue = new Map<number, FrameRequestCallback>();
  let nextHandle = 1;

  beforeEach(async () => {
    now = 1000;
    queue = new Map();
    nextHandle = 1;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const handle = nextHandle++;
      queue.set(handle, cb);
      return handle;
    });
    vi.stubGlobal("cancelAnimationFrame", (h: number) => queue.delete(h));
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
    engine = await fakeEngine();
  });
  afterEach(() => {
    engine.stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function ticks(n: number): Promise<void> {
    for (let i = 0; i < n; i++) {
      now += 1000 / 60;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) {
        cb(now);
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  it.each(Object.entries(CASES))("Viewer.%s", async (_name, c) => {
    const { Viewer } = await import("../packages/ui/src/Viewer.ts");
    const v = await Viewer.create(element() as HTMLElement, {
      engine,
      globe: false,
      imagery: false,
      credits: false,
      timeControls: false,
      stars: false,
      moon: false,
      cityLights: false,
      ...c.options,
    });
    await v.ready;
    c.prepare?.(v);
    await ticks(120);
    expect(queue.size, "settled: no tick asked for").toBe(0);
    const before = engine.stats.framesRendered;
    c.change(v);
    c.check?.(v);
    if (c.draws !== false) {
      expect(queue.size, "the change woke the loop").toBe(1);
    }
    await ticks(120);
    const drawn = engine.stats.framesRendered - before;
    if (c.draws === true) {
      expect(drawn, "views drawn").toBeGreaterThan(0);
    } else if (c.draws === false) {
      expect(drawn, "views drawn").toBe(0);
    }
    expect(queue.size, "asleep again").toBe(0);
    v.destroy();
  });
});
