// A glTF file's nodes as named parts of a placement, with overrides per
// part, and its animations played per placement on the world's scene clock
// (CS-1563). The fixture is a small GLB built here: no network, and the
// scene clock is a hand-set one driven through a stubbed animation frame.
// On demand (CS-1775), each change a host makes wakes a sleeping loop and
// draws once, and an animation whose sampled time can't change draws
// nothing: the last block counts the animation frames asked for and the
// views drawn, as test/onDemandSetters.test.ts does.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// The decoders' wasm modules don't load in Node; the fixture needs none.
vi.mock("../packages/core/src/io/decoders.ts", () => ({
  decodeDraco: async () => {
    throw new Error("no Draco");
  },
  transcodeKtx2: async () => {
    throw new Error("no KTX2");
  },
}));
import { parseGltf } from "../packages/core/src/io/gltfParse.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import type {
  ClockChange,
  SceneClock,
} from "../packages/core/src/core/sceneClock.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type {
  ModelPlacement,
  ModelResource,
} from "../packages/core/src/scene/gltfModel.ts";
import {
  sampleInto,
  trsMatrix,
  type ModelAnimation,
} from "../packages/core/src/scene/modelParts.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { fakeEngine } from "./fakeGpu.ts";

/* eslint-disable @typescript-eslint/no-explicit-any -- hand-built glTF JSON */
type Json = any;

/** A GLB of `json` and its BIN chunk. */
function glb(json: Json, bin: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.byteLength / 4) * 4;
  const binLength = Math.ceil(bin.byteLength / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + binLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  const at = 20 + jsonLength;
  view.setUint32(at, binLength, true);
  view.setUint32(at + 4, 0x004e4942, true);
  out.set(bin, at + 8);
  return out;
}

const S = Math.SQRT1_2;

/**
 * The fixture: a body with two wheels that share a name, a door with an
 * unnamed child, a lamp placed by a matrix, and a node no scene reaches.
 * "spin" turns the door about z (LINEAR) and lifts the body (STEP); "slide"
 * moves the first wheel (CUBICSPLINE). Its weights channel and its channel
 * on the lamp's matrix are skipped.
 */
function fixture(): Uint8Array {
  // Each accessor's floats, in order: one bufferView each.
  const arrays: Array<{ data: number[]; type: string }> = [
    { data: [0, 0, 0, 1, 0, 0, 0, 1, 0], type: "VEC3" }, // 0 positions
    { data: [0, 1, 2], type: "SCALAR" }, // 1 spin's times
    { data: [0, 0, 0, 1, 0, 0, S, S, 0, 0, 1, 0], type: "VEC4" }, // 2 spin's turns
    { data: [0, 1], type: "SCALAR" }, // 3 the lift's times
    { data: [0, 0, 0, 0, 0, 5], type: "VEC3" }, // 4 the lift
    { data: [0, 2], type: "SCALAR" }, // 5 slide's times
    // 6 slide's in-tangent, value and out-tangent per key: from x 1 to 3.
    {
      data: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0],
      type: "VEC3",
    },
  ];
  const floats = arrays.flatMap((a) => a.data);
  const bin = new Uint8Array(new Float32Array(floats).buffer);
  let offset = 0;
  const bufferViews: Json[] = [];
  const accessors: Json[] = [];
  arrays.forEach((a, i) => {
    bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: a.data.length * 4,
    });
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type]!;
    accessors.push({
      bufferView: i,
      componentType: 5126,
      count: a.data.length / width,
      type: a.type,
    });
    offset += a.data.length * 4;
  });
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: "body", children: [1, 2, 3, 5] },
      { name: "Wheel", mesh: 0, translation: [1, 0, 0] },
      { name: "Wheel", mesh: 0, translation: [-1, 0, 0] },
      { name: "Door", mesh: 0, translation: [0, 2, 0], children: [4] },
      { mesh: 0, translation: [0, 0, 1] },
      {
        name: "Lamp",
        mesh: 0,
        matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 3, 1],
      },
      { name: "Orphan", mesh: 0 },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews,
    accessors,
    animations: [
      {
        name: "spin",
        samplers: [
          { input: 1, output: 2, interpolation: "LINEAR" },
          { input: 3, output: 4, interpolation: "STEP" },
        ],
        channels: [
          { sampler: 0, target: { node: 3, path: "rotation" } },
          { sampler: 1, target: { node: 0, path: "translation" } },
          { sampler: 1, target: { node: 0, path: "weights" } },
          { sampler: 1, target: { node: 5, path: "translation" } },
        ],
      },
      {
        name: "slide",
        samplers: [{ input: 5, output: 6, interpolation: "CUBICSPLINE" }],
        channels: [{ sampler: 0, target: { node: 1, path: "translation" } }],
      },
    ],
  };
  return glb(json, bin);
}

async function parseFixture(): Promise<GltfAsset> {
  const bytes = fixture();
  const { asset } = await parseGltf(
    "https://content.test/car.glb",
    "rgba8",
    () => Promise.resolve(new Response(bytes.slice())),
  );
  return asset;
}

/** A scene clock set by hand. */
class FakeClock implements SceneClock {
  seconds = 0;
  rate = 1;
  paused = false;
  change: ClockChange = "steady";
  private readonly listeners = new Set<() => void>();
  watch(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  set(seconds: number, change: ClockChange = "jump"): void {
    this.seconds = seconds;
    this.change = change;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function translation(x: number, y: number, z: number): Float64Array {
  const m = Float64Array.from(IDENTITY);
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

/** Column-major a × b. */
function mul(a: ArrayLike<number>, b: ArrayLike<number>): Float64Array {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[k * 4 + r]! * b[c * 4 + k]!;
      }
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

/** A rotation by `angle` about z. */
function aboutZ(angle: number): Float64Array {
  const m = Float64Array.from(IDENTITY);
  m[0] = Math.cos(angle);
  m[1] = Math.sin(angle);
  m[4] = -Math.sin(angle);
  m[5] = Math.cos(angle);
  return m;
}

function close(actual: ArrayLike<number>, expected: ArrayLike<number>): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(actual[i]).toBeCloseTo(expected[i]!, 6);
  }
}

describe("glTF nodes as parts, read from the file", () => {
  it("keeps the reached nodes' names, parents and matrices, and the node channels", async () => {
    const asset = await parseFixture();
    const nodes = asset.nodes!;
    expect(nodes.map((n) => n?.name)).toEqual([
      "body",
      "Wheel",
      "Wheel",
      "Door",
      undefined,
      "Lamp",
      undefined, // the orphan: no scene reaches it
    ]);
    expect(nodes.map((n) => n?.parent)).toEqual([-1, 0, 0, 0, 3, 0, undefined]);
    expect(nodes[5]!.trs).toBeUndefined(); // a matrix node takes no channel
    close(nodes[3]!.matrix, translation(0, 2, 0));
    expect(asset.draws.map((d) => d.node)).toEqual([1, 2, 3, 4, 5]);
    const [spin, slide] = asset.animations!;
    expect(spin!.name).toBe("spin");
    expect(spin!.duration).toBe(2);
    expect(spin!.channels.map((c) => [c.node, c.path])).toEqual([
      [3, "rotation"],
      [0, "translation"],
    ]);
    expect(slide!.channels[0]!.interpolation).toBe("CUBICSPLINE");
    expect(asset.warnings).toContain(
      "glTF: animation channels on morph target weights aren't played yet; skipped",
    );
    expect(asset.warnings).toContain(
      "glTF: animations[0].channels[3] targets a node with a matrix; skipped",
    );
  });

  it("samples STEP, LINEAR (slerp) and CUBICSPLINE keys, holding the ends", async () => {
    const asset = await parseFixture();
    const [spin, slide] = asset.animations!;
    const out = new Float64Array(4);
    const turn = spin!.channels[0]!;
    sampleInto(turn, 0.5, out, 0);
    // Halfway from 0 to 90 degrees: 45 degrees about z.
    close(out, [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]);
    sampleInto(turn, -1, out, 0);
    close(out, [0, 0, 0, 1]);
    sampleInto(turn, 9, out, 0);
    close(out, [0, 0, 1, 0]);
    const lift = spin!.channels[1]!;
    sampleInto(lift, 0.99, out, 0);
    close(out.subarray(0, 3), [0, 0, 0]);
    sampleInto(lift, 1, out, 0);
    close(out.subarray(0, 3), [0, 0, 5]);
    // Zero tangents: the Hermite curve is smoothstep from 1 to 3.
    sampleInto(slide!.channels[0]!, 0.5, out, 0);
    const s = 0.25;
    close(out.subarray(0, 3), [1 + 2 * (3 * s * s - 2 * s * s * s), 0, 0]);
    // T × R × S as glTF composes it.
    const trs = Float64Array.of(1, 2, 3, 0, 0, S, S, 2, 2, 2);
    const m = trsMatrix(trs, 0, new Float64Array(16));
    close(
      m,
      mul(
        translation(1, 2, 3),
        mul(
          aboutZ(Math.PI / 2),
          [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1],
        ),
      ),
    );
  });
});

describe("ModelPlacement parts and animations", () => {
  let engine: Engine;
  let world: World;
  let model: ModelResource;

  beforeAll(async () => {
    engine = await fakeEngine();
  });

  afterEach(() => {
    model?.release();
    engine.removeWorld(world);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** A world with a view, and the fixture uploaded without axis correction. */
  async function setup(): Promise<void> {
    world = engine.createWorld();
    engine.addView({ target: new OffscreenTarget(64, 64), world });
    model = engine.uploadModel(world, await parseFixture(), {
      axes: "none",
    });
  }

  function place(): ModelPlacement {
    return model.place({ modelMatrix: Float64Array.from(IDENTITY) });
  }

  /** The placement's draw of node `node` (its draws follow the file's walk). */
  function drawOf(placement: ModelPlacement, node: number) {
    const d = model.template.draws.findIndex((x) => x.node === node);
    return placement.draws[d]!;
  }

  /** Where node `node`'s draw is now, relative to the placement's root. */
  function at(placement: ModelPlacement, node: number): Float64Array {
    return world.drawMatrix(drawOf(placement, node))!;
  }

  it("names parts by node names, with node[<index>] where a name repeats or is missing", async () => {
    await setup();
    const p = place();
    expect(p.parts()).toEqual([
      "/body",
      "/body/node[1]",
      "/body/node[2]",
      "/body/Door",
      "/body/Door/node[4]",
      "/body/Lamp",
    ]);
    const door = p.part("/body/Door");
    expect(door.name).toBe("Door");
    // An index segment names a named node too, and gives the same handle.
    expect(p.part("/body/node[3]")).toBe(door);
    expect(() => p.part("/body/Orphan")).toThrow(/no part has that path/);
    expect(() => p.part("/body/node[6]")).toThrow(/no part has that path/);
    expect(() => p.part("body")).toThrow(/no part has that path/);
    p.remove();
    expect(() => p.parts()).toThrow(/removed/);
  });

  it("moves a part's subtree with its matrix, in this placement only", async () => {
    await setup();
    const a = place();
    const b = place();
    // As placed: the file's matrices, composed.
    close(at(a, 4), translation(0, 2, 1));
    const door = a.part("/body/Door");
    door.matrix = translation(0, 10, 0);
    close(at(a, 3), translation(0, 10, 0));
    close(at(a, 4), translation(0, 10, 1)); // its child follows
    close(at(a, 1), translation(1, 0, 0)); // a sibling doesn't
    close(at(b, 4), translation(0, 2, 1)); // the other placement doesn't
    close(door.modelMatrix(), translation(0, 10, 0));
    close(door.matrix!, translation(0, 10, 0));
    // A parent's override composes over the child's file matrix.
    a.part("/body").matrix = translation(100, 0, 0);
    close(at(a, 4), translation(100, 10, 1));
    // Cleared: back to the file's.
    door.matrix = undefined;
    a.part("/body").matrix = undefined;
    expect(door.matrix).toBeUndefined();
    close(at(a, 4), translation(0, 2, 1));
    expect(() => {
      door.matrix = [1, 2, 3];
    }).toThrow(/16 finite numbers/);
    a.remove();
    b.remove();
    expect(() => {
      door.matrix = translation(0, 0, 0);
    }).toThrow(/removed/);
  });

  it("hides a part's subtree, which can't show again below it", async () => {
    await setup();
    const p = place();
    const visible = vi.spyOn(world, "setTransformVisible");
    const door = p.part("/body/Door");
    const child = p.part("/body/Door/node[4]");
    door.show = false;
    expect(visible.mock.calls.map((c) => c[1])).toEqual([false, false]);
    visible.mockClear();
    child.show = false;
    door.show = true;
    // The door shows; its child stays hidden by its own override.
    expect(visible.mock.calls.map((c) => c[1])).toEqual([false, true, false]);
    expect(door.show).toBe(true);
    expect(child.show).toBe(false);
    visible.mockClear();
    door.show = true; // no change, no writes
    expect(visible).not.toHaveBeenCalled();
    p.remove();
  });

  it("tints and fades a part's subtree, composing down, and frees what it made", async () => {
    await setup();
    const p = place();
    // Each draw's last color, copied: the caller may reuse its array.
    const colors = new Map<unknown, number[]>();
    const setColor = world.setColor.bind(world);
    vi.spyOn(world, "setColor").mockImplementation((draw, color) => {
      colors.set(draw, Array.from(color));
      setColor(draw, color);
    });
    const twin = vi.spyOn(world, "materialWithFlags");
    const free = vi.spyOn(world, "removeMaterial");
    const shown = vi.spyOn(world, "setVisible");
    const colorOf = (node: number) => colors.get(drawOf(p, node))!;
    p.part("/body/Door").tint = [1, 0, 0];
    close(colorOf(3), [1, 0, 0, 1]);
    close(colorOf(4), [1, 0, 0, 1]);
    expect(twin).not.toHaveBeenCalled();
    p.part("/body").tint = [0.5, 0.5, 0.5];
    close(colorOf(4), [0.5, 0, 0, 1]);
    close(colorOf(1), [0.5, 0.5, 0.5, 1]);
    p.part("/body/Door").opacity = 0.5;
    close(colorOf(4), [0.5, 0, 0, 0.5]);
    // Its two draws draw blended, with a twin of their material each.
    expect(twin).toHaveBeenCalledTimes(2);
    p.part("/body/Door").opacity = 0;
    expect(shown).toHaveBeenCalledWith(drawOf(p, 4), false);
    p.part("/body/Door").opacity = 1;
    expect(free).toHaveBeenCalledTimes(2);
    expect(shown).toHaveBeenLastCalledWith(drawOf(p, 4), true);
    expect(p.part("/body/Door").tint).toEqual([1, 0, 0]);
    expect(() => {
      p.part("/body").opacity = 2;
    }).toThrow(/0 to 1/);
    // Twins still held go with the placement.
    p.part("/body/Lamp").opacity = 0.25;
    free.mockClear();
    p.remove();
    expect(free).toHaveBeenCalledTimes(1);
  });

  it("plays an animation per placement on the scene clock, scrubbed and paused with it", async () => {
    await setup();
    let now = 1_000;
    const queue = new Map<number, FrameRequestCallback>();
    let handle = 1;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      queue.set(handle, cb);
      return handle++;
    });
    vi.stubGlobal("cancelAnimationFrame", (h: number) => queue.delete(h));
    const frame = async () => {
      now += 1000 / 60;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) {
        cb(now);
      }
      await new Promise((resolve) => setImmediate(resolve));
    };
    const clock = new FakeClock();
    clock.seconds = 5_000;
    engine.cameras.setClock(world, clock);
    const a = place();
    const b = place();
    const spin = a.animations[0]!;
    expect(a.animations.map((x) => x.name)).toEqual(["spin", "slide"]);
    expect(spin.duration).toBe(2);
    expect(spin.playing).toBe(false);
    engine.start();
    try {
      spin.play();
      // At its time 0: the file's pose.
      close(at(a, 3), translation(0, 2, 0));
      clock.set(5_000.5, "steady");
      await frame();
      expect(spin.timeAt(clock.seconds)).toBeCloseTo(0.5, 12);
      // 45 degrees about z at the door; its child turns with it.
      close(at(a, 3), mul(translation(0, 2, 0), aboutZ(Math.PI / 4)));
      close(
        at(a, 4),
        mul(
          translation(0, 2, 0),
          mul(aboutZ(Math.PI / 4), translation(0, 0, 1)),
        ),
      );
      // The other placement of the same model doesn't move.
      close(at(b, 3), translation(0, 2, 0));
      // Past 1 s the STEP channel lifts the body, and everything on it.
      clock.set(5_001, "steady");
      await frame();
      close(at(a, 1), translation(1, 0, 5));
      close(at(a, 3), mul(translation(0, 2, 5), aboutZ(Math.PI / 2)));
      // Scrubbed back, it goes back.
      clock.set(5_000.25);
      await frame();
      close(at(a, 1), translation(1, 0, 0));
      close(at(a, 3), mul(translation(0, 2, 0), aboutZ(Math.PI / 8)));
      // Looping: 2.5 s in is 0.5 s in.
      clock.set(5_002.5);
      await frame();
      expect(spin.timeAt(clock.seconds)).toBeCloseTo(0.5, 9);
      // Paused, it holds while the clock moves.
      spin.pause();
      clock.set(5_003.5);
      await frame();
      expect(spin.timeAt(clock.seconds)).toBeCloseTo(0.5, 9);
      close(at(a, 3), mul(translation(0, 2, 0), aboutZ(Math.PI / 4)));
      // Twice the rate, from where it was.
      spin.rate = 2;
      spin.play();
      clock.set(5_003.75);
      await frame();
      expect(spin.timeAt(clock.seconds)).toBeCloseTo(1, 9);
      // Not looping, it holds its last pose.
      spin.loop = false;
      clock.set(5_010);
      await frame();
      expect(spin.timeAt(clock.seconds)).toBe(2);
      close(at(a, 3), mul(translation(0, 2, 5), aboutZ(Math.PI)));
      // An override holds against the animation.
      a.part("/body/Door").matrix = translation(0, 7, 0);
      await frame();
      close(at(a, 3), translation(0, 7, 5)); // under the lifted body
      a.part("/body/Door").matrix = undefined;
      // Stopped: the file's pose comes back.
      spin.stop();
      expect(spin.playing).toBe(false);
      close(at(a, 3), translation(0, 2, 0));
      close(at(a, 1), translation(1, 0, 0));
      // Played from its time offset, then paused: posed there, and held.
      const slide = b.animations[1]!;
      slide.timeOffset = 1;
      slide.play();
      slide.pause();
      close(at(b, 1), translation(2, 0, 0));
      clock.set(5_020);
      await frame();
      close(at(b, 1), translation(2, 0, 0));
    } finally {
      engine.stop();
      a.remove();
      b.remove();
    }
    expect(() => spin.play()).toThrow(/removed/);
  });

  it("poses playing animations when a frame is rendered outside the loop", async () => {
    await setup();
    const clock = new FakeClock();
    clock.seconds = 10;
    engine.cameras.setClock(world, clock);
    const p = place();
    const slide = p.animations[1]!;
    slide.play();
    clock.seconds = 11;
    engine.renderFrame();
    close(at(p, 1), translation(2, 0, 0));
    p.remove();
  });
});

describe("parts and animations on instances, on demand, and per tick", () => {
  let engine: Engine;
  let world: World;
  let model: ModelResource;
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
    world = engine.createWorld();
    engine.addView({ target: new OffscreenTarget(64, 64), world });
    model = engine.uploadModel(world, await parseFixture(), { axes: "none" });
  });
  afterEach(() => {
    engine.stop();
    model.release();
    engine.removeWorld(world);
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
      await new Promise((resolve) => setImmediate(resolve));
    }
    return ran;
  }

  /** The views drawn while `run` runs. */
  async function drawn(run: () => Promise<unknown>): Promise<number> {
    const before = engine.stats.framesRendered;
    await run();
    return engine.stats.framesRendered - before;
  }

  /** Starts the engine and lets it settle: no tick asked for. */
  async function settle(): Promise<void> {
    engine.start();
    await ticks(30);
    expect(queue.size, "settled: no tick asked for").toBe(0);
  }

  /** A scene clock on the world at `seconds`, moved by hand. */
  function clockAt(seconds: number): FakeClock {
    const clock = new FakeClock();
    clock.seconds = seconds;
    engine.cameras.setClock(world, clock);
    return clock;
  }

  function place(options: Partial<Parameters<ModelResource["place"]>[0]> = {}) {
    return model.place({
      modelMatrix: Float64Array.from(IDENTITY),
      ...options,
    } as Parameters<ModelResource["place"]>[0]);
  }

  it("a placement with instances refuses a part matrix and has no animations", () => {
    const p = place({
      instances: {
        matrices: [...IDENTITY, ...translation(5, 0, 0)],
      },
    });
    // Its node matrices are in its instances: a part's would leave them
    // conjugated by the old one.
    expect(() => {
      p.part("/body/Door").matrix = translation(0, 1, 0);
    }).toThrow(/instances/);
    expect(p.part("/body/Door").matrix).toBeUndefined();
    expect(p.animations).toEqual([]);
    // Show, tint and opacity don't touch node matrices: they still work.
    p.part("/body/Door").show = false;
    expect(p.part("/body/Door").show).toBe(false);
    // The same model placed without instances has both.
    const plain = place();
    expect(plain.animations.map((a) => a.name)).toEqual(["spin", "slide"]);
    plain.part("/body/Door").matrix = translation(0, 1, 0);
    p.remove();
    plain.remove();
  });

  /**
   * Each mutation member's change on a settled engine, and the views it
   * draws: 1, the image changes; 0, it doesn't, and `why` says why.
   */
  const SETTERS: Array<{
    name: string;
    change: (p: ModelPlacement) => void;
    draws: 0 | 1;
    why?: string;
  }> = [
    {
      name: "ModelPart.matrix",
      change: (p) => (p.part("/body/Door").matrix = translation(0, 9, 0)),
      draws: 1,
    },
    {
      name: "ModelPart.show",
      change: (p) => (p.part("/body/Door").show = false),
      draws: 1,
    },
    {
      name: "ModelPart.tint",
      change: (p) => (p.part("/body/Door").tint = [1, 0, 0]),
      draws: 1,
    },
    {
      name: "ModelPart.opacity",
      change: (p) => (p.part("/body/Door").opacity = 0.5),
      draws: 1,
    },
    {
      name: "ModelAnimation.timeOffset",
      change: (p) => {
        const spin = p.animations[0]!;
        spin.play();
        spin.pause();
        spin.timeOffset = 0.5;
      },
      draws: 1,
    },
    {
      name: "ModelAnimation.rate",
      change: (p) => (p.animations[0]!.rate = 2),
      draws: 0,
      why: "its time stays continuous: nothing moves until the clock does",
    },
    {
      name: "ModelAnimation.loop",
      change: (p) => (p.animations[0]!.loop = false),
      draws: 0,
      why: "its time stays continuous: nothing moves until the clock does",
    },
  ];

  it.each(SETTERS)(
    "$name outside a tick wakes a sleeping loop and draws what it changes, once",
    async ({ change, draws }) => {
      clockAt(100);
      const p = place();
      await settle();
      const views = await drawn(async () => {
        change(p);
        expect(queue.size, "the change woke the loop").toBe(draws);
        expect(await ticks(120), "ticks run").toBe(draws);
      });
      expect(views, "views drawn").toBe(draws);
      expect(queue.size, "asleep again").toBe(0);
      p.remove();
    },
  );

  it("a time offset starts an animation that far in, on the same clock, and a change moves it by the difference", async () => {
    const clock = clockAt(100);
    const a = place();
    const b = place();
    await settle();
    const [x, y] = [a.animations[0]!, b.animations[0]!];
    expect(x.timeOffset).toBe(0);
    expect(() => (x.timeOffset = Number.NaN)).toThrow(RangeError);
    y.timeOffset = 0.5;
    x.play();
    y.play();
    expect(x.timeAt(clock.seconds)).toBe(0);
    expect(y.timeAt(clock.seconds)).toBeCloseTo(0.5, 12);
    clock.set(100.25, "steady");
    expect(x.timeAt(clock.seconds)).toBeCloseTo(0.25, 12);
    expect(y.timeAt(clock.seconds)).toBeCloseTo(0.75, 12);
    // Scaled by the rate, and a change while running moves it by the difference.
    x.rate = 2;
    x.timeOffset = 0.25;
    expect(x.timeAt(clock.seconds)).toBeCloseTo(0.25 + 0.5, 12);
    // Stopped, it keeps its offset, and plays again from it.
    y.stop();
    expect(y.timeOffset).toBe(0.5);
    y.play();
    expect(y.timeAt(clock.seconds)).toBeCloseTo(0.5, 12);
    a.remove();
    b.remove();
  });

  it("a paused or stopped animation leaves the loop idle", async () => {
    const clock = clockAt(100);
    const p = place();
    const spin = p.animations[0]!;
    await settle();
    spin.play();
    clock.set(100.25, "steady");
    expect(await drawn(() => ticks(1))).toBe(1);
    spin.pause();
    expect(await ticks(30), "paused, nothing asks for a tick").toBe(0);
    // A clock that moves wakes the loop, but the paused pose doesn't draw.
    clock.set(101, "steady");
    expect(await drawn(() => ticks(30))).toBe(0);
    expect(spin.timeAt(clock.seconds)).toBeCloseTo(0.25, 12);
    // Stopped, the file's pose draws once, then the loop sleeps.
    spin.stop();
    expect(await drawn(() => ticks(30))).toBe(1);
    clock.set(102, "steady");
    expect(await drawn(() => ticks(30))).toBe(0);
    expect(queue.size).toBe(0);
    p.remove();
  });

  it("a playing animation whose time can't change draws nothing more: no clock, rate 0", async () => {
    const p = place();
    const [spin, slide] = p.animations as [ModelAnimation, ModelAnimation];
    await settle();
    // No clock: 0 seconds, so it holds its pose at its time.
    spin.timeOffset = 0.5;
    spin.play();
    expect(spin.playing).toBe(true);
    expect(await drawn(() => ticks(30))).toBe(1);
    engine.wake();
    expect(await drawn(() => ticks(30)), "a wake draws nothing").toBe(0);
    expect(spin.timeAt(0)).toBe(0.5);
    close(at(p, 3), mul(translation(0, 2, 0), aboutZ(Math.PI / 4)));
    // Rate 0 under a moving clock: the same.
    spin.pause();
    const clock = clockAt(100);
    await ticks(30);
    slide.timeOffset = 1;
    slide.play();
    slide.rate = 0;
    expect(await drawn(() => ticks(30))).toBe(1);
    clock.set(150, "steady");
    expect(await drawn(() => ticks(30))).toBe(0);
    expect(slide.timeAt(clock.seconds)).toBe(1);
    expect(queue.size).toBe(0);
    p.remove();
  });

  it("a clamped animation under a playing clock draws at its end, then stops playing and draws no more", async () => {
    const clock = clockAt(100);
    const p = place();
    const spin = p.animations[0]!;
    await settle();
    // A clock tick alone draws nothing here: what draws below is the pose.
    clock.set(100.1, "steady");
    expect(await drawn(() => ticks(1))).toBe(0);
    spin.loop = false;
    spin.play();
    let seconds = 100.1;
    /** One tick of a playing clock: `dt` scene seconds. */
    const step = async (dt: number) => {
      seconds += dt;
      clock.set(seconds, "steady");
      return drawn(() => ticks(1));
    };
    expect(await step(0.5)).toBe(1);
    expect(spin.playing).toBe(true);
    // Past its end: posed there once, and it stops playing.
    expect(await step(5)).toBe(1);
    expect(spin.playing).toBe(false);
    expect(spin.timeAt(clock.seconds)).toBe(2);
    close(at(p, 3), mul(translation(0, 2, 5), aboutZ(Math.PI)));
    // The clock keeps playing: each tick runs, and none draws.
    for (let i = 0; i < 10; i++) {
      expect(await step(1 / 60)).toBe(0);
    }
    // Scrubbed back, it holds: it is no longer stepped.
    seconds = 100;
    clock.set(seconds);
    expect(await drawn(() => ticks(30))).toBe(0);
    expect(spin.timeAt(clock.seconds)).toBe(2);
    expect(queue.size, "asleep once the clock stops").toBe(0);
    // Played again from its end, it has nowhere to go.
    spin.play();
    expect(spin.playing).toBe(false);
    // Backward from its end, it plays to its start and stops there.
    spin.rate = -1;
    spin.play();
    expect(spin.playing).toBe(true);
    expect(await step(3)).toBe(1);
    expect(spin.playing).toBe(false);
    expect(spin.timeAt(clock.seconds)).toBe(0);
    p.remove();
  });

  it("a removed world's placements step no more", async () => {
    const other = engine.createWorld();
    const otherModel = engine.uploadModel(other, await parseFixture(), {
      axes: "none",
    });
    const p = otherModel.place({ modelMatrix: Float64Array.from(IDENTITY) });
    const kept = place();
    p.animations[0]!.play();
    kept.animations[0]!.play();
    const steps = (engine as unknown as { animationSteps: unknown[] })
      .animationSteps;
    expect(steps.length).toBe(2);
    engine.removeWorld(other);
    expect(steps.length, "only the kept world's").toBe(1);
    const errors = engine.errors.length;
    engine.renderFrame();
    expect(engine.errors.length).toBe(errors);
    kept.remove();
    expect(steps.length).toBe(0);
  });

  it("a removed placement's controllers throw, rate and loop too", () => {
    const p = place();
    const spin = p.animations[0]!;
    p.remove();
    expect(() => (spin.rate = 2)).toThrow(/removed/);
    expect(() => (spin.loop = false)).toThrow(/removed/);
    expect(() => spin.play()).toThrow(/removed/);
  });

  it("stepping a playing animation allocates no lists, views or sets per tick", async () => {
    const clock = clockAt(100);
    let captured: (() => void) | undefined;
    const animate = engine.modelAnimation.animate;
    vi.spyOn(engine.modelAnimation, "animate").mockImplementation((w, step) => {
      captured = step;
      return animate(w, step);
    });
    const p = place();
    const [spin, slide] = p.animations as [ModelAnimation, ModelAnimation];
    spin.play();
    slide.play();
    expect(captured).toBeDefined();
    const table = (p as unknown as { parts_: Record<string, unknown> }).parts_;
    const scratch = () => [
      table.animatedList,
      table.posedList,
      table.changedList,
      table.marks,
      table.stack,
    ];
    const lists = new Set(scratch().slice(0, 2));
    const fixed = scratch().slice(2);
    const run = (engine as unknown as { animationRun: unknown[] }).animationRun;
    const stepAll = () =>
      (engine as unknown as { stepAnimations(): void }).stepAnimations();
    stepAll(); // the first copies the step list: it changed
    let views = 0;
    let slices = 0;
    let sets = 0;
    const subarray = Float64Array.prototype.subarray;
    vi.spyOn(Float64Array.prototype, "subarray").mockImplementation(function (
      this: Float64Array,
      ...args: [number?, number?]
    ) {
      views++;
      return subarray.apply(this, args);
    });
    const slice = Array.prototype.slice;
    vi.spyOn(Array.prototype, "slice").mockImplementation(function (
      this: unknown[],
      ...args: [number?, number?]
    ) {
      slices++;
      return slice.apply(this, args);
    });
    const RealSet = globalThis.Set;
    globalThis.Set = class extends RealSet<unknown> {
      constructor(values?: Iterable<unknown>) {
        super(values);
        sets++;
      }
    } as SetConstructor;
    const before = world.version;
    try {
      for (let i = 1; i <= 20; i++) {
        clock.seconds = 100 + i / 30;
        stepAll();
      }
    } finally {
      globalThis.Set = RealSet;
    }
    vi.mocked(Float64Array.prototype.subarray).mockRestore();
    vi.mocked(Array.prototype.slice).mockRestore();
    expect(world.version, "the steps wrote transforms").toBeGreaterThan(before);
    expect({ views, slices, sets }).toEqual({ views: 0, slices: 0, sets: 0 });
    // The same scratch arrays, swapped between two lists.
    const now = scratch();
    expect(lists.has(now[0]) && lists.has(now[1])).toBe(true);
    expect(now.slice(2).every((x, k) => x === fixed[k])).toBe(true);
    expect(
      (engine as unknown as { animationRun: unknown[] }).animationRun,
    ).toBe(run);
    p.remove();
  });

  /** Where node `node`'s draw is now, relative to the placement's root. */
  function at(placement: ModelPlacement, node: number): Float64Array {
    const d = model.template.draws.findIndex((x) => x.node === node);
    return world.drawMatrix(placement.draws[d]!)!;
  }
});
