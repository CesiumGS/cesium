// On demand, the engine's commands and the overlays wake the loop and draw
// what they change, once (CS-1775): the commands that called
// `requestRender()` before (`setMoonMap`, `Environment.setSky`,
// `StrokeSet.setStyle`, `VectorLayer.setParameter`, `ModelPool.setUniform`,
// `captureWanted`, `PointSource.update`); an overlay's fields, read at each
// tick and never modified (frozen, sealed and class overlays); and the
// setters given the value they already hold, or a NaN, which draw no more
// than once. test/onDemandSetters.test.ts covers each public setter.
//
// The engine runs on the fake device of test/fakeGpu.ts; requestAnimationFrame
// is a queue flushed by hand, one 60 Hz tick at a time (as
// test/onDemandSetters.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as v3 from "../packages/core/src/math/vec3.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { captureWanted } from "../packages/core/src/scene/revisions.ts";
import { uniformLayout } from "../packages/core/src/scene/uniforms.ts";
import type { Overlay, View } from "../packages/core/src/scene/View.ts";
import { ModelPool } from "../packages/core/src/vector/ModelPool.ts";
import { PointSource } from "../packages/core/src/vector/PointSource.ts";
import { StrokeSet } from "../packages/core/src/vector/StrokeSet.ts";
import { VectorLayer } from "../packages/core/src/vector/VectorLayer.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;
const ORIGIN = v3.vec3(R, 0, 0);

describe("on demand, commands and overlays draw what they change, once (CS-1775)", () => {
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
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
      queue.delete(handle);
    });
    engine = await fakeEngine();
  });
  afterEach(() => {
    engine.stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Runs `n` display refreshes; returns the animation frame callbacks run. */
  async function ticks(n: number): Promise<number> {
    let ran = 0;
    for (let i = 0; i < n; i++) {
      now += 1000 / 60;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) {
        ran++;
        cb(now);
      }
      // Readbacks and loads resolve between ticks.
      await new Promise((resolve) => setImmediate(resolve));
    }
    return ran;
  }

  /** A view on a started engine; `before` adds content first. */
  async function settled(before?: (view: View) => void): Promise<View> {
    const view = engine.addView({
      target: new OffscreenTarget(640, 360),
      world: engine.createWorld(),
    });
    view.camera.lookAt(ORIGIN, 0, -Math.PI / 2, 100);
    before?.(view);
    engine.start();
    await ticks(30);
    expect(queue.size, "settled: no tick asked for").toBe(0);
    return view;
  }

  /**
   * Makes `change` on a settled engine: whether it woke the loop, and the
   * views drawn by the ticks after it, until it sleeps again.
   */
  async function after(change: () => void): Promise<{
    woke: boolean;
    drawn: number;
  }> {
    const before = engine.stats.framesRendered;
    change();
    const woke = queue.size === 1;
    await ticks(120);
    expect(queue.size, "asleep again").toBe(0);
    return { woke, drawn: engine.stats.framesRendered - before };
  }

  const once = { woke: true, drawn: 1 };

  describe("the commands that asked for a render", () => {
    it("Engine.setMoonMap", async () => {
      await settled();
      expect(await after(() => engine.setMoonMap(null))).toEqual(once);
    });

    it("Environment.setSky", async () => {
      await settled();
      expect(await after(() => engine.environment.setSky())).toEqual(once);
    });

    it("StrokeSet.setStyle", async () => {
      let set!: StrokeSet;
      await settled((view) => {
        set = new StrokeSet(engine, view.world!, {
          capacity: 16,
          origin: ORIGIN,
        });
      });
      expect(await after(() => set.setStyle({ width: 7 }))).toEqual(once);
      set.destroy();
    });

    it("VectorLayer.setParameter", async () => {
      let source!: PointSource;
      await settled((view) => {
        source = new PointSource(engine, view.world!, {
          capacity: 8,
          origin: ORIGIN,
        });
      });
      const world = engine.views[0]!.world!;
      const layer = await VectorLayer.create(engine, world, {
        source,
        style: {
          parameters: { near: { default: 500 } },
          layers: [
            {
              filter: "${view.distance} >= ${param.near}",
              shape: "circle",
              size: 8,
              fill: { color: "#ff0000" },
            },
          ],
        },
      });
      await ticks(30);
      expect(queue.size, "settled: no tick asked for").toBe(0);
      expect(await after(() => layer.setParameter("near", 900))).toEqual(once);
      layer.destroy();
    });

    it("ModelPool.setUniform", async () => {
      // The style write alone, on a pool's state: a pool needs a loaded
      // model, and this is all `setUniform` reads.
      const view = await settled();
      const styleLayout = uniformLayout({ near: { type: "f32" } });
      const pool = {
        styleLayout,
        styleData: new DataView(
          new ArrayBuffer(Math.max(16, styleLayout.bytes)),
        ),
        styleBuffer: {},
        engine: { gpu: { device: { queue: { writeBuffer: () => {} } } } },
        world: view.world,
      };
      expect(
        await after(() =>
          ModelPool.prototype.setUniform.call(
            pool as unknown as ModelPool,
            "near",
            900,
          ),
        ),
      ).toEqual(once);
    });

    it("captureWanted", async () => {
      await settled();
      expect(await after(() => captureWanted(engine))).toEqual(once);
    });

    it("PointSource.update", async () => {
      let source!: PointSource;
      await settled((view) => {
        source = new PointSource(engine, view.world!, {
          capacity: 8,
          origin: ORIGIN,
        });
        source.count = 2;
      });
      expect(
        await after(() =>
          source.update(0, new Float32Array([1, 2, 3, 0, 4, 5, 6, 0])),
        ),
      ).toEqual(once);
    });
  });

  describe("a setter given the value it holds draws nothing", () => {
    const VIEW = [
      "shadows",
      "ambientOcclusion",
      "ambientOcclusionRadius",
      "translucencyMethod",
      "fxaa",
      "cityLights",
      "occlusionCulling",
      "occlusionFeedback",
    ] as const;
    const ENGINE = ["occlusionCulling", "occlusionFeedback"] as const;
    /** Assigns `key` the value it holds. */
    const again = (owner: object, key: string): void => {
      const record = owner as Record<string, unknown>;
      const value = record[key];
      record[key] = value;
    };
    const cases: ReadonlyArray<readonly [string, (view: View) => void]> = [
      ...VIEW.map(
        (key) => [`View.${key}`, (view: View) => again(view, key)] as const,
      ),
      ...ENGINE.map(
        (key) => [`Engine.${key}`, () => again(engine, key)] as const,
      ),
    ];

    it.each(cases)("%s", async (_name, same) => {
      const view = await settled();
      const revision = view.revision;
      expect(await after(() => same(view))).toEqual({
        woke: false,
        drawn: 0,
      });
      expect(view.revision, "View.revision").toBe(revision);
    });
  });

  describe("a NaN in the sky's inputs draws once, not on every tick", () => {
    it.each([
      ["sunDirection", () => (engine.sunDirection = [Number.NaN, 0, 0])],
      [
        "icrfToFixed",
        () => (engine.icrfToFixed = [Number.NaN, 0, 0, 0, 1, 0, 0, 0, 1]),
      ],
    ])("%s", async (_name, set) => {
      await settled();
      expect(await after(set)).toEqual(once);
      // The next wake's tick sees nothing new.
      expect(await after(() => engine.wake())).toEqual({
        woke: true,
        drawn: 0,
      });
    });
  });

  describe("an overlay", () => {
    function line(): Overlay {
      return {
        positions: new Float64Array([R, 0, 0, R, 10, 0]),
        count: 2,
        color: [1, 1, 1, 1],
      };
    }

    /** `change`, then a wake: the views drawn until the loop sleeps. */
    async function drawnViews(change: () => void): Promise<number> {
      change();
      engine.wake();
      let views = 0;
      for (let i = 0; i < 120 && queue.size > 0; i++) {
        const before = engine.stats.framesRendered;
        await ticks(1);
        if (engine.stats.framesRendered > before) {
          views += engine.stats.views;
        }
      }
      expect(queue.size, "asleep again").toBe(0);
      return views;
    }

    /** The overlay's own fields, as `Object.getOwnPropertyDescriptors` sees them. */
    function own(overlay: object): Record<string, PropertyDescriptor> {
      return Object.getOwnPropertyDescriptors(overlay);
    }

    const wake = () => engine.wake();

    it("is never modified: its fields stay the host's own data", async () => {
      const overlay = line();
      const before = own(overlay);
      await settled((view) => void view.overlays.push(overlay));
      expect(own(overlay)).toEqual(before);
      expect(Object.keys(overlay)).toEqual(["positions", "count", "color"]);
    });

    it("its color reassigned shows at the next tick: a wake draws it, once", async () => {
      const overlay = line();
      await settled((view) => void view.overlays.push(overlay));
      // The assignment alone doesn't wake a sleeping loop.
      expect(await after(() => (overlay.color = [1, 0, 0, 1]))).toEqual({
        woke: false,
        drawn: 0,
      });
      expect(await after(wake)).toEqual(once);
      // The same values again, or a new tuple of them: nothing to draw.
      overlay.color = [1, 0, 0, 1];
      expect(await after(wake)).toEqual({ woke: true, drawn: 0 });
    });

    it("its color written in place, its count or its positions array reassigned, draw at the wake", async () => {
      const overlay = line();
      await settled((view) => void view.overlays.push(overlay));
      (overlay.color as unknown as number[])[1] = 0.5;
      expect(await after(wake)).toEqual(once);
      overlay.count = 0;
      expect(await after(wake)).toEqual(once);
      overlay.positions = new Float64Array([R, 0, 0, R, 0, 10]);
      expect(await after(wake)).toEqual(once);
    });

    it("its positions written in place, then a wake: one draw", async () => {
      const overlay = line();
      await settled((view) => void view.overlays.push(overlay));
      overlay.positions[4] = 20;
      expect(await after(wake)).toEqual(once);
      // Nothing moved since: nothing to draw.
      expect(await after(wake)).toEqual({ woke: true, drawn: 0 });
    });

    it("frozen: added, replaced and removed without throwing; never modified", async () => {
      const overlay = Object.freeze(line());
      const before = own(overlay);
      const view = await settled();
      expect(await after(() => void view.overlays.push(overlay))).toEqual(once);
      const next = Object.freeze({ ...line(), color: [0, 0, 1, 1] as const });
      expect(await after(() => (view.overlays[0] = next))).toEqual(once);
      expect(await after(() => void view.overlays.splice(0, 1))).toEqual(once);
      expect(Object.isFrozen(overlay)).toBe(true);
      expect(own(overlay)).toEqual(before);
    });

    it("sealed: never modified, and its fields assigned draw at the wake", async () => {
      const overlay = Object.seal(line());
      const before = own(overlay);
      const view = await settled();
      expect(await after(() => void view.overlays.push(overlay))).toEqual(once);
      expect(own(overlay)).toEqual(before);
      overlay.count = 0;
      expect(await after(wake)).toEqual(once);
      overlay.color = [0, 1, 0, 1];
      expect(await after(wake)).toEqual(once);
      expect(Object.isSealed(overlay)).toBe(true);
      expect(Object.keys(own(overlay))).toEqual(Object.keys(before));
      expect(own(overlay).color).toHaveProperty("value");
    });

    it("a class's instance with getters: read fresh at each tick, never shadowed", async () => {
      class Track implements Overlay {
        readonly positions = new Float64Array([R, 0, 0, R, 10, 0, R, 20, 0]);
        #shown = 2;
        #red = 1;
        get count(): number {
          return this.#shown;
        }
        get color(): readonly [number, number, number, number] {
          return [this.#red, 1, 1, 1];
        }
        grow(): void {
          this.#shown = 3;
        }
        dim(): void {
          this.#red = 0.5;
        }
      }
      const track = new Track();
      const before = own(track);
      const prototype = Object.getOwnPropertyDescriptors(Track.prototype);
      const view = await settled((v) => void v.overlays.push(track));
      expect(own(track)).toEqual(before);
      expect(Object.getOwnPropertyDescriptors(Track.prototype)).toEqual(
        prototype,
      );
      track.grow();
      expect(await after(wake)).toEqual(once);
      expect(view.overlays[0]!.count).toBe(3);
      track.dim();
      expect(await after(wake)).toEqual(once);
      expect(await after(wake)).toEqual({ woke: true, drawn: 0 });
    });

    it("shared by two views: a change draws both; removed from one, only the other", async () => {
      const overlay = line();
      const first = await settled((view) => void view.overlays.push(overlay));
      const second = engine.addView({
        target: new OffscreenTarget(320, 180),
        world: first.world!,
      });
      second.camera.lookAt(ORIGIN, 0, -Math.PI / 2, 100);
      second.overlays.push(overlay);
      await ticks(30);
      expect(queue.size, "settled with both").toBe(0);
      expect(await drawnViews(() => (overlay.count = 0))).toBe(2);
      expect(await drawnViews(() => {})).toBe(0);
      expect(await drawnViews(() => void second.overlays.splice(0, 1))).toBe(1);
      expect(await drawnViews(() => (overlay.count = 2))).toBe(1);
    });

    it("removed from its view, its changes draw nothing", async () => {
      const overlay = line();
      const view = await settled((v) => void v.overlays.push(overlay));
      expect(await after(() => void view.overlays.splice(0, 1))).toEqual(once);
      const revision = view.revision;
      overlay.color = [0, 1, 0, 1];
      expect(await after(wake)).toEqual({ woke: true, drawn: 0 });
      expect(view.revision).toBe(revision);
    });

    it("its view removed from the engine, the engine keeps nothing of it", async () => {
      const overlay = line();
      const view = await settled((v) => void v.overlays.push(overlay));
      expect(() => engine.removeView(view)).not.toThrow();
      // The overlays' fingerprint was on the view (CS-1511, rule 5), and
      // the view's slots are cleared when it ends.
      expect("overlayKeys" in engine).toBe(false);
      const slots = view.slots as unknown as { values: unknown[] };
      expect(slots.values.filter((v) => v !== undefined)).toEqual([]);
      overlay.count = 0;
      expect(await after(wake)).toEqual({ woke: true, drawn: 0 });
    });

    it("a link's footprint draws when its source moves, and sleeps when it doesn't", async () => {
      const source = await settled();
      const target = engine.addView({
        target: new OffscreenTarget(320, 180),
        world: source.world!,
      });
      target.camera.lookAt(ORIGIN, 0, -Math.PI / 2, 10_000);
      const color: [number, number, number, number] = [1, 0, 0, 1];
      engine.link(source, target, {
        modes: ["footprint"],
        footprintColor: color,
      });
      await ticks(30);
      expect(queue.size, "settled with the link: no tick asked for").toBe(0);
      // The source moved, and the footprint it draws in the target.
      expect(
        await drawnViews(() => source.camera.lookAt(ORIGIN, 0.3, -1, 150)),
      ).toBe(2);
      // A wake with nothing moved draws neither.
      expect(await drawnViews(() => {})).toBe(0);
      // The link copied the host's color: writing it later isn't the link's.
      expect(target.overlays[0]!.color).not.toBe(color);
      color[1] = 1;
      expect(await drawnViews(() => {})).toBe(0);
    });
  });
});
