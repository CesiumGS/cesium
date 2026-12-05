import { beforeAll, describe, expect, it } from "vitest";
import fixtureJson from "../cesium-runtime/crates/style-tree/readback/largeScene.json";
import {
  CANDIDATES,
  MAX_ROWS_PER_DISPATCH,
  measureLargeScene,
} from "../bench/largeScene.ts";
import {
  type LargeSceneFixture,
  CollisionGrid,
  PADDING,
  PAN_PER_TICK,
  SCREEN,
  candidates,
  collide,
  cpuAgreement,
  feature,
  hash,
} from "../bench/largeSceneCpu.ts";
import { LAB_SUITES } from "../bench/suite/commands/lab.mjs";
import { HARNESSES } from "../lab/pages.ts";
import { fakeDevice, heldDevice, installGpuGlobals } from "./fakeGpu.ts";

/**
 * CS-1854's Lab suite (bench/largeScene.ts) without a browser: its data
 * matches cesium-runtime's generator, its CPU stand-ins agree with the
 * runtime's answers and a brute-force placement, and its harness runs end
 * to end on the fake GPU with every dispatch inside the bound.
 */
const fixture = fixtureJson as LargeSceneFixture;

beforeAll(() => {
  installGpuGlobals();
});

describe("the large scene's data", () => {
  it("is generated as the runtime generates it", () => {
    // large_scene.rs's `the_generator_is_pinned`.
    expect(hash(0)).toBe(0);
    expect(hash(1)).toBe(0x688990c0);
    expect(fixture.features).toBe(fixture.tiles * fixture.tileFeatures);
    expect(fixture.features).toBeGreaterThanOrEqual(1_000_000);
    const [h, p] = feature(0, fixture.seed);
    expect(h).toBeGreaterThanOrEqual(3);
    expect(h).toBeLessThanOrEqual(300);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThan(1);
  });

  it("the CPU stand-in agrees with the runtime's column evaluator at every sample and time", () => {
    const a = cpuAgreement(fixture);
    expect(a.compared).toBe(
      fixture.samples.length * fixture.answers.length * fixture.stride,
    );
    expect(a.worstRatio).toBeLessThanOrEqual(1);
  });

  it("a mutated style would show: a slower pulse differs", () => {
    expect(cpuAgreement(fixture, 0.25).worstRatio).toBeGreaterThan(1);
  });

  it("a wrong generator would show: shifted features differ", () => {
    const shifted = {
      ...fixture,
      samples: fixture.samples.map((i) => i + 1),
    };
    expect(cpuAgreement(shifted).worstRatio).toBeGreaterThan(1);
  });
});

describe("collision's CPU stand-in", () => {
  /** Every pair of shown boxes, by brute force: none overlap. */
  function overlaps(n: number, tick: number): number {
    const c = candidates(n, fixture.seed);
    const shown = new Uint8Array(n);
    collide(c, tick, new CollisionGrid(n), shown);
    const boxes: number[][] = [];
    const dx = (tick * PAN_PER_TICK) % SCREEN.width;
    for (let k = 0; k < n; k++) {
      if (shown[k]) {
        let x = c.x[k]! - dx;
        if (x < 0) {
          x += SCREEN.width;
        }
        const hw = c.halfWidth[k]! + PADDING;
        const hh = c.halfHeight[k]! + PADDING;
        boxes.push([x - hw, c.y[k]! - hh, x + hw, c.y[k]! + hh]);
      }
    }
    let bad = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i]!, boxes[j]!];
        if (a[0]! < b[2]! && a[2]! > b[0]! && a[1]! < b[3]! && a[3]! > b[1]!) {
          bad++;
        }
      }
    }
    return bad;
  }

  it("never shows two overlapping labels", () => {
    expect(overlaps(2_000, 0)).toBe(0);
    expect(overlaps(2_000, 17)).toBe(0);
  });

  it("shows the first candidate in order whenever it fits on screen, and is deterministic", () => {
    const c = candidates(500, fixture.seed);
    const a = new Uint8Array(500);
    const b = new Uint8Array(500);
    const placedA = collide(c, 5, new CollisionGrid(500), a);
    const placedB = collide(c, 5, new CollisionGrid(500), b);
    expect(placedA).toBe(placedB);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(placedA).toBeGreaterThan(0);
    expect(placedA).toBeLessThan(500);
    // Nothing is placed before the first candidate whose box fits on screen,
    // so that one is always shown, and every one before it is not.
    for (const tick of [0, 5, 100]) {
      const s = new Uint8Array(500);
      collide(c, tick, new CollisionGrid(500), s);
      const dx = (tick * PAN_PER_TICK) % SCREEN.width;
      const first = Array.from({ length: 500 }, (_, k) => k).find((k) => {
        let x = c.x[k]! - dx;
        if (x < 0) {
          x += SCREEN.width;
        }
        const hw = c.halfWidth[k]! + PADDING;
        const hh = c.halfHeight[k]! + PADDING;
        return (
          x - hw >= 0 &&
          c.y[k]! - hh >= 0 &&
          x + hw <= SCREEN.width &&
          c.y[k]! + hh <= SCREEN.height
        );
      });
      expect(first).toBeDefined();
      expect(s[first!]).toBe(1);
      expect(s.subarray(0, first!).every((v) => v === 0)).toBe(true);
    }
  });
});

describe("the harness on the fake GPU", () => {
  it("runs every path, bounds every dispatch, and says which slots aren't built", async () => {
    let clock = 0;
    const device = fakeDevice({});
    const result = await measureLargeScene({
      device,
      fixture,
      tiles: 4,
      candidates: 300,
      ticks: { warm: 1, cpu: 2, gpu: 3, collision: 2 },
      now: () => (clock += 1),
    });
    expect(result.features).toBe(4 * fixture.tileFeatures);
    const byPath = Object.fromEntries(result.rows.map((r) => [r.path, r]));
    expect(Object.keys(byPath)).toEqual([
      "cpu-fused-standin",
      "gpu-generated-per-tile",
      "gpu-generated-chunked",
      "gpu-interpreter",
      "cpu-form",
      "gpu-kernel",
    ]);
    expect(byPath["cpu-fused-standin"]).toMatchObject({
      status: "measured",
      agrees: true,
      ticks: 2,
      median: 1,
    });
    expect(byPath["gpu-generated-per-tile"]).toMatchObject({
      status: "measured",
      dispatches: 4,
      ticks: 3,
      timer: "wall",
    });
    expect(byPath["gpu-generated-chunked"]!.dispatches).toBe(
      Math.ceil(result.features / MAX_ROWS_PER_DISPATCH),
    );
    // The fake GPU reads back zeros, so its answers can't agree.
    expect(byPath["gpu-generated-per-tile"]!.agrees).toBe(false);
    expect(byPath["gpu-interpreter"]).toMatchObject({
      status: "not built yet",
      median: null,
    });
    expect(byPath["gpu-interpreter"]!.note).toContain("item 5");
    expect(byPath["gpu-kernel"]).toMatchObject({ status: "not built yet" });
    expect(byPath["gpu-kernel"]!.note).toContain("CS-1327");
    expect(byPath["gpu-kernel"]!.note).toContain("build item 9");
    expect(byPath["cpu-form"]).toMatchObject({
      status: "measured",
      count: 300,
    });
    expect(result.placed).toBeGreaterThan(0);
  });

  it("rejects a lost device: nothing more is submitted", async () => {
    const held = heldDevice();
    let submits = 0;
    const queue = held.device.queue;
    const submit = queue.submit.bind(queue);
    queue.submit = (commands) => {
      submits++;
      submit(commands);
    };
    held.lose("test loss");
    await expect(
      measureLargeScene({
        device: held.device,
        fixture,
        tiles: 2,
        candidates: 50,
        ticks: { warm: 1, cpu: 1, gpu: 2, collision: 1 },
      }),
    ).rejects.toThrow("was lost");
    expect(submits).toBe(0);
  });

  it("covers the whole scene at its full size in chunks inside the bound", () => {
    expect(fixture.features).toBeLessThanOrEqual(MAX_ROWS_PER_DISPATCH * 4);
    expect(fixture.tileFeatures).toBeLessThanOrEqual(MAX_ROWS_PER_DISPATCH);
    // Tiles bind as slices of one buffer: 256-byte aligned offsets.
    expect((fixture.tileFeatures * 4) % 256).toBe(0);
    expect((MAX_ROWS_PER_DISPATCH * 4) % 256).toBe(0);
    expect(CANDIDATES).toBe(20_000);
  });
});

describe("the Lab's catalog", () => {
  it("lists the suite in Dyno's Lab and the lab command", () => {
    expect(LAB_SUITES).toContain("largeScene");
    const page = HARNESSES.find((h) => h.id === "large-scene");
    expect(page).toMatchObject({
      page: "/bench/largeScene.html",
      entry: "runLargeScene",
    });
  });
});
