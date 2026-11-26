// The LOD transition word (CS-121): signed start, the dither flag, the clock's
// epoch rebase, `View.lodTransitions` "smooth" | "pop". The leaving set that
// uses the negative sign is CS-122's; this holds the word, its math and its names.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lodSetting } from "../packages/ui/src/engine.ts";
import { fakeEngine } from "./fakeGpu.ts";
import { ViewLayout } from "../packages/core/src/render/generated/layouts.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { ModelPool } from "../packages/core/src/vector/ModelPool.ts";
import { PointSource } from "../packages/core/src/vector/PointSource.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { DrawConstants } from "../packages/core/src/render/drawConstants.ts";
import {
  IMAGERY_FADE_WORD,
  PATCH_ISO_SHIFT,
  RECORD_WORDS,
  RecordFlags,
  rebasedStart,
  TRANSITION_WORD,
  VIEW_STRIDE,
} from "../packages/core/src/render/layout.ts";
import {
  CLOCK_KEEP_SECONDS,
  CLOCK_REBASE_SECONDS,
  TRANSITION_MAX_SECONDS,
  TRANSITION_SECONDS,
  TransitionClock,
  morphEase,
  reversedStart,
  transitionShown,
} from "../packages/core/src/streaming/transitions.ts";

/** When the shader clock rebases: an hour, and what it leaves. */
const HOUR_MARK = CLOCK_REBASE_SECONDS + CLOCK_KEEP_SECONDS;

const slang = readFileSync(
  new URL("../packages/core/src/shaders/surface.slang", import.meta.url),
  "utf8",
);
const common = readFileSync(
  new URL("../packages/core/src/shaders/common.slang", import.meta.url),
  "utf8",
);

describe("the signed transition word", () => {
  it("shows a tile coming in as e(t) of itself and one going out as 1 − e(t)", () => {
    const d = TRANSITION_SECONDS;
    expect(transitionShown(2, 2, d)).toBe(0);
    expect(transitionShown(2, 2 + d / 2, d)).toBeCloseTo(0.5, 12);
    expect(transitionShown(2, 2 + d, d)).toBe(1);
    expect(transitionShown(-2, 2, d)).toBe(1);
    expect(transitionShown(-2, 2 + d / 2, d)).toBeCloseTo(0.5, 12);
    expect(transitionShown(-2, 2 + d, d)).toBe(0);
    // A word of 0 is no transition: all of the tile.
    expect(transitionShown(0, 5, d)).toBe(1);
    // Before the start nothing has happened yet.
    expect(transitionShown(2, 1, d)).toBe(0);
    expect(transitionShown(-2, 1, d)).toBe(1);
  });

  it("reads the sign in the vertex stage, and leaves a dither record's word to the fragment stage", () => {
    expect(slang).toContain(
      "float t = clamp((view.time.x - abs(r.transition)) / max(view.transition.x, 0.001), 0.0, 1.0);",
    );
    expect(slang).toContain(
      "float shift = (r.transition > 0.0 ? 1.0 - e : e) * m.w;",
    );
    expect(slang).toContain(
      "r.transition != 0.0 && (r.flags & DITHER_TRANSITION_FLAG) == 0u",
    );
    expect(common).toContain("public float transition;");
    expect(common).not.toMatch(/public float morph;/);
  });

  it("has a flag of its own that the shader's constant twins", () => {
    expect(slang).toContain(
      `static const uint DITHER_TRANSITION_FLAG = ${RecordFlags.ditherTransition}u;`,
    );
    const others = Object.entries(RecordFlags)
      .filter(([name]) => name !== "ditherTransition")
      .reduce((all, [, bit]) => all | bit, 0);
    expect(RecordFlags.ditherTransition & others).toBe(0);
    expect(Number.isInteger(Math.log2(RecordFlags.ditherTransition))).toBe(
      true,
    );
    // Below the patch draws' division count (bits 16 to 23).
    expect(RecordFlags.ditherTransition).toBeLessThan(1 << PATCH_ISO_SHIFT);
  });

  it("is written signed through the constants seam, 0 for none", () => {
    const constants = new DrawConstants(8);
    const word = (index: number) =>
      constants.f32[index * RECORD_WORDS + TRANSITION_WORD]!;
    expect(constants.setTransition(3, 2.5)).toBe(true);
    expect(word(3)).toBe(2.5);
    expect(constants.setTransition(3, 2.5)).toBe(false);
    expect(constants.setTransition(3, -2.5)).toBe(true);
    expect(word(3)).toBe(-2.5);
    expect(constants.setTransition(3, 0)).toBe(true);
    expect(word(3)).toBe(0);
  });
});

describe("a reversal", () => {
  const d = 0.4;
  it("restarts at 1 − t in the other direction, so the shown amount doesn't jump", () => {
    for (const word of [3, -3]) {
      for (let k = 0; k <= 20; k++) {
        const now = 3 + (k / 20) * d;
        const before = transitionShown(word, now, d);
        const reversed = reversedStart(word, now, d);
        expect(Math.sign(reversed)).toBe(-Math.sign(word));
        expect(transitionShown(reversed, now, d)).toBeCloseTo(before, 12);
      }
    }
  });

  it("then carries on in the new direction", () => {
    // Coming in from 3, turned around half way: it goes out from there.
    const now = 3 + d / 4;
    const shown = transitionShown(3, now, d);
    const back = reversedStart(3, now, d);
    expect(back).toBeLessThan(0);
    let last = shown;
    for (let k = 1; k <= 10; k++) {
      const next = transitionShown(back, now + (k / 10) * d, d);
      expect(next).toBeLessThanOrEqual(last + 1e-12);
      last = next;
    }
    expect(last).toBe(0);
  });

  it("reversing twice is where it began, and 0 has nothing to reverse", () => {
    const now = 3.1;
    const twice = reversedStart(reversedStart(3, now, d), now, d);
    expect(transitionShown(twice, now, d)).toBeCloseTo(
      transitionShown(3, now, d),
      12,
    );
    expect(reversedStart(0, now, d)).toBe(0);
  });

  it("clamps a word not yet started and one long done", () => {
    // Not started (the word is in the future): shown 0 coming in; reversed, it is all there.
    expect(transitionShown(reversedStart(5, 4, d), 4, d)).toBe(0);
    // Long done: reversed at progress 1, it starts going out now from all of it.
    expect(transitionShown(reversedStart(1, 4, d), 4, d)).toBe(1);
  });

  it("keeps a sign in the first moments of a clock, where the restart would fall at or below 0", () => {
    // 0.1 s into a transition that began at 0.05, with a 0.3 s duration, a restart at
    // 1 − t would be at −0.15: the floor keeps it a start going out.
    for (const word of [0.05, -0.05]) {
      const back = reversedStart(word, 0.1, 0.3);
      expect(Math.sign(back)).toBe(-Math.sign(word));
      expect(Math.abs(back)).toBeGreaterThan(0);
    }
    expect(reversedStart(0.05, 0.1, 0.3)).toBe(-1e-3);
  });

  it("eases symmetrically", () => {
    for (let k = 0; k <= 10; k++) {
      expect(morphEase(1 - k / 10)).toBeCloseTo(1 - morphEase(k / 10), 12);
    }
  });
});

describe("the clock's epoch rebase", () => {
  it("leaves the clock alone below an hour, then moves the epoch by whole hours", () => {
    const clock = new TransitionClock(1000);
    expect(clock.rebase(1000 + (HOUR_MARK - 0.5) * 1000)).toBe(0);
    expect(clock.epochMs).toBe(1000);
    const at = 1000 + (HOUR_MARK + 0.75) * 1000;
    const shift = clock.rebase(at);
    expect(shift).toBe(CLOCK_REBASE_SECONDS);
    expect(clock.seconds(at)).toBeCloseTo(CLOCK_KEEP_SECONDS + 0.75, 9);
    // And it doesn't rebase again until another hour.
    expect(clock.rebase(at + 1000)).toBe(0);
    // A render that comes late takes off as many hours as it can, and leaves at least the keep.
    const late = new TransitionClock(0);
    const lateAt = (2.5 * CLOCK_REBASE_SECONDS + 0.5) * 1000;
    expect(late.rebase(lateAt)).toBe(2 * CLOCK_REBASE_SECONDS);
    expect(late.seconds(lateAt)).toBeCloseTo(
      0.5 * CLOCK_REBASE_SECONDS + 0.5,
      6,
    );
  });

  it("keeps a start's sign, and 0 as 0", () => {
    expect(rebasedStart(3601, 3598)).toBe(3);
    expect(rebasedStart(-3601, 3598)).toBe(-3);
    expect(rebasedStart(0, 3598)).toBe(0);
    // A start older than the shift is done by any duration, with its sign.
    expect(rebasedStart(5, 3598)).toBe(1e-3);
    expect(rebasedStart(-5, 3598)).toBe(-1e-3);
  });

  it("keeps a transition that spans a rebase continuous, in both directions", () => {
    const clock = new TransitionClock(500);
    const d = TRANSITION_SECONDS;
    const constants = new DrawConstants(8);
    const slotIn = 1;
    const slotOut = 2;
    const slotFade = 3;
    const slotIdle = 4;
    const slotBoth = 5;
    // The clock reads 0.1 s short of the hour mark when the transitions start; the rebase lands 0.1 s later.
    const startMs = 500 + (HOUR_MARK - 0.1) * 1000;
    const startSeconds = clock.seconds(startMs);
    constants.setTransition(slotIn, startSeconds);
    constants.setTransition(slotOut, -startSeconds);
    constants.setImageryFade(slotFade, 7, startSeconds);
    // A tile geomorphing while its imagery fades carries both words.
    constants.setTransition(slotBoth, startSeconds);
    constants.setImageryFade(slotBoth, 7, startSeconds);
    const word = (slot: number, w = TRANSITION_WORD) =>
      constants.f32[slot * RECORD_WORDS + w]!;
    // Where the shader is at each step, as the vertex stage computes it
    // (f32 starts, the view block's clock).
    const step = (ms: number, shown: (slot: number) => number[]) => {
      const rows: number[][] = [];
      for (let k = 0; k <= 10; k++) {
        const now = ms + (k / 10) * d * 1000;
        const shift = clock.rebase(now);
        if (shift > 0) {
          const changed = constants.rebaseClock(shift);
          expect(changed.sort()).toEqual([slotIn, slotOut, slotFade, slotBoth]);
        }
        rows.push(shown(now));
      }
      return rows;
    };
    // Reference: the same transitions on a clock that never rebases, in f64.
    const never = new TransitionClock(500);
    const expectedIn: number[] = [];
    const expectedOut: number[] = [];
    for (let k = 0; k <= 10; k++) {
      const nowMs = startMs + (k / 10) * d * 1000;
      expectedIn.push(transitionShown(startSeconds, never.seconds(nowMs), d));
      expectedOut.push(transitionShown(-startSeconds, never.seconds(nowMs), d));
    }
    const rows = step(startMs, (now) => [
      transitionShown(word(slotIn), clock.seconds(now), d),
      transitionShown(word(slotOut), clock.seconds(now), d),
      transitionShown(word(slotFade, IMAGERY_FADE_WORD), clock.seconds(now), d),
      transitionShown(word(slotBoth), clock.seconds(now), d),
      transitionShown(word(slotBoth, IMAGERY_FADE_WORD), clock.seconds(now), d),
    ]);
    // The rebase did land inside the span (the epoch moved).
    expect(clock.epochMs).toBeGreaterThan(500);
    rows.forEach(([shownIn, shownOut, shownFade, bothMorph, bothFade], k) => {
      expect(shownIn).toBeCloseTo(expectedIn[k]!, 3);
      expect(shownOut).toBeCloseTo(expectedOut[k]!, 3);
      expect(shownFade).toBeCloseTo(expectedIn[k]!, 3);
      // The record with both words: neither is left on the old clock.
      expect(bothMorph).toBeCloseTo(expectedIn[k]!, 3);
      expect(bothFade).toBeCloseTo(expectedIn[k]!, 3);
    });
    // The shown amount never jumps between steps either.
    for (let k = 1; k < rows.length; k++) {
      expect(Math.abs(rows[k]![0]! - rows[k - 1]![0]!)).toBeLessThan(0.25);
    }
    // The words are small now, and an idle record's stayed 0.
    expect(Math.abs(word(slotIn))).toBeLessThan(10);
    expect(word(slotIdle)).toBe(0);
  });

  it("is longer than any transition the engine runs", () => {
    expect(CLOCK_KEEP_SECONDS).toBeGreaterThan(TRANSITION_MAX_SECONDS);
  });
});

describe("View.lodTransitions", () => {
  it("takes 'smooth' or 'pop' from the URL, and no alias for the old name", () => {
    expect(lodSetting("smooth")).toBe("smooth");
    expect(lodSetting("pop")).toBe("pop");
    expect(lodSetting("morph")).toBeUndefined();
    expect(lodSetting(null)).toBeUndefined();
    expect(lodSetting("")).toBeUndefined();
  });
});

describe("the engine's rebase", () => {
  let engine: Engine;
  let now = 5000;
  // A fresh engine each: its clock's epoch starts at its creation.
  beforeEach(async () => {
    now = 5000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    engine = await fakeEngine();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function world() {
    return engine.createWorld({
      maxDraws: 8,
      vertexBytes: 1 << 16,
      indexBytes: 1 << 16,
    });
  }
  /** The view block's time at the next render. */
  function viewTime(view: ReturnType<Engine["addView"]>): number {
    engine.renderFrame();
    const slot = engine.raster.viewFrames.get(view)!.slot;
    return engine.raster.viewData[
      slot * (VIEW_STRIDE / 4) + ViewLayout.time / 4
    ]!;
  }

  it("moves the views' time and every record's start together when the clock passes an hour", () => {
    const w = world();
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: w,
    });
    const mesh = w.addMesh(createBox());
    const coming = w.addDraw({ mesh });
    const going = w.addDraw({ mesh });
    const both = w.addDraw({ mesh });
    const idle = w.addDraw({ mesh });
    const read = (draw: { index: number }, word = TRANSITION_WORD) =>
      w.draws.recordsF32[draw.index * RECORD_WORDS + word]!;
    // Just before the hour mark: a transition in each direction is under way.
    now = 5000 + (HOUR_MARK - 0.2) * 1000;
    const before = viewTime(view);
    expect(before).toBeCloseTo(HOUR_MARK - 0.2, 3);
    const started = before - 0.05;
    w.setDrawTransition(coming, started);
    w.setDrawTransition(going, -started);
    w.setDrawTransition(both, started);
    w.setImageryFade(both, 7, started);
    const versionBefore = w.version;
    // The next render, 0.4 s on, crosses it.
    now += 400;
    const after = viewTime(view);
    expect(after).toBeLessThan(CLOCK_KEEP_SECONDS + 1);
    expect(w.version).toBeGreaterThan(versionBefore);
    // Each draw shows what the old clock says at that moment, on the new one.
    for (const [draw, word, at] of [
      [coming, started, TRANSITION_WORD],
      [going, -started, TRANSITION_WORD],
      [both, started, TRANSITION_WORD],
      [both, started, IMAGERY_FADE_WORD],
    ] as const) {
      const start = read(draw, at);
      expect(Math.abs(start)).toBeLessThan(CLOCK_KEEP_SECONDS + 1);
      expect(Math.sign(start)).toBe(Math.sign(word));
      expect(transitionShown(start, after, TRANSITION_SECONDS)).toBeCloseTo(
        transitionShown(word, before + 0.4, TRANSITION_SECONDS),
        3,
      );
    }
    expect(read(idle)).toBe(0);
  });

  it("leaves Engine.time counting up through the rebase, for the clocks that keep their own state on it", () => {
    const w = world();
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: w,
    });
    now = 5000 + (HOUR_MARK - 0.1) * 1000;
    const shaderBefore = viewTime(view);
    const timeBefore = engine.time;
    now += 300;
    const shaderAfter = viewTime(view);
    // The shader clock dropped by the hour; Engine.time went on by 0.3 s.
    expect(shaderBefore - shaderAfter).toBeGreaterThan(
      CLOCK_REBASE_SECONDS - 1,
    );
    expect(engine.time).toBeCloseTo(timeBefore + 0.3, 6);
    expect(engine.time).toBeGreaterThan(CLOCK_REBASE_SECONDS);
  });

  it("keeps live points' positions continuous through the rebase, from the parameters the kernels get", () => {
    const w = world();
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: w,
    });
    const delay = 1;
    const points = new PointSource(engine, w, {
      capacity: 4,
      origin: Float64Array.of(6378137, 0, 0),
      delay,
    });
    const inner = points as unknown as {
      paramsData: ArrayBuffer;
      updateData: ArrayBuffer;
      place(pass: unknown): void;
    };
    const pass = {
      setBindGroup() {},
      setPipeline() {},
      dispatchWorkgroups() {},
    };
    // A sample stamped 0.5 s before the hour mark: the update kernel gets its
    // stamp as `update.now` (t1 = now, t0 = now − delay, as points.slang has
    // them), and the frame kernel gets `params.time` at each later render.
    now = 5000 + (HOUR_MARK - 0.5) * 1000;
    viewTime(view);
    points.update(0, new Float32Array([1, 2, 3, 4]));
    const t1 = new Float32Array(inner.updateData)[2]!;
    const t0 = t1 - delay;
    const fractions: number[] = [];
    for (let k = 0; k <= 10; k++) {
      now = 5000 + (HOUR_MARK - 0.5 + k * 0.1) * 1000;
      viewTime(view);
      inner.place(pass);
      const time = new Float32Array(inner.paramsData)[0]!;
      // points.slang: shown(s, params.time − params.delay).
      fractions.push(Math.min(1, Math.max(0, (time - delay - t0) / (t1 - t0))));
    }
    // The rebase fell inside the span.
    expect(engine.scene.clock.epochMs).toBeGreaterThan(5000);
    expect(fractions[0]).toBeCloseTo(0, 2);
    expect(fractions[10]).toBeCloseTo(1, 2);
    for (let k = 1; k < fractions.length; k++) {
      expect(fractions[k]! - fractions[k - 1]!).toBeCloseTo(0.1, 2);
    }
    points.destroy();
  });

  it("gives a style's ${view.time} the same value on a point layer and a model layer, across the rebase", () => {
    const w = world();
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: w,
    });
    // A point layer's kernel reads the view block's time (pointCull.slang
    // `styleTime`); a model layer's reads the pool's `time`, which
    // ModelPool.encode writes. Both go through `EngineScene.styleTime`.
    const writes: Float32Array[] = [];
    const encode = (
      ModelPool.prototype as unknown as {
        encode(this: unknown, pass: unknown): void;
      }
    ).encode;
    const pool = {
      world: { instanceGeneration: 1 },
      instanceGeneration: 1,
      source: {
        capacity: 1,
        count: 1,
        mesh: { points: { anchors: 0, streams: 0, stride: 4 } },
      },
      slots: 1,
      parts: 1,
      paramsData: new ArrayBuffer(256),
      params: {},
      group: {},
      kernels: { reset: {}, bin: {}, cut: {}, claim: {}, hide: {} },
      engine: {
        views: [] as unknown[],
        scene: engine.scene,
        time: 0,
        gpu: {
          device: {
            queue: {
              writeBuffer: (_b: unknown, _o: number, data: ArrayBuffer) =>
                writes.push(new Float32Array(data.slice(0))),
            },
          },
        },
      },
    };
    const pass = {
      setBindGroup() {},
      setPipeline() {},
      dispatchWorkgroups() {},
    };
    const both = (at: number): [number, number] => {
      now = at;
      pool.engine.time = engine.time;
      const pointLayer = viewTime(view);
      encode.call(pool, pass);
      return [pointLayer, writes.at(-1)![8]!];
    };
    const [pointBefore, modelBefore] = both(5000 + (HOUR_MARK - 0.1) * 1000);
    expect(modelBefore).toBe(pointBefore);
    expect(pointBefore).toBeGreaterThan(CLOCK_REBASE_SECONDS);
    const [pointAfter, modelAfter] = both(5000 + (HOUR_MARK + 0.4) * 1000);
    // The rebase fell between them: both dropped, and they still agree.
    expect(pointAfter).toBeLessThan(CLOCK_KEEP_SECONDS + 1);
    expect(modelAfter).toBe(pointAfter);
  });
});

describe("the style time", () => {
  it("is fixed once a render: a later read in the same render is the same value", async () => {
    let now = 5000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const engine = await fakeEngine();
    const view = engine.addView({
      target: new OffscreenTarget(64, 48),
      world: engine.createWorld({ maxDraws: 4 }),
    });
    expect(view).toBeDefined();
    now = 6000;
    engine.renderFrame();
    const fixed = engine.scene.styleTime();
    expect(fixed).toBeCloseTo(1, 6);
    // The clock moves on inside the tick; the value the writers share doesn't.
    now = 6500;
    expect(engine.scene.styleTime()).toBe(fixed);
    engine.renderFrame();
    expect(engine.scene.styleTime()).toBeCloseTo(1.5, 6);
    vi.restoreAllMocks();
  });
});
