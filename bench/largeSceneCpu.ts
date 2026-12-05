// CS-1854: the large scene's data and its CPU stand-ins, with no DOM and no
// GPU, so Node tests run them as the Lab page does (bench/largeScene.ts).
//
// - The features: generated from each one's index and a seed, bit for bit as
//   cesium-runtime's `large_scene.rs` generates them, so the runtime's
//   answers at its sample features (readback/largeScene.json) check both.
// - Style evaluation on the CPU, a tile at a time: a fused TypeScript
//   stand-in. It is one row-by-row loop, hand-specialized to the one style
//   the fixture holds (its constants folded in), in binary64 with V8's
//   Math.sin and Math.log1p. It is not the runtime's column evaluator (node
//   by node over columns, `eval.rs`, with pxfm's functions), which the
//   runtime's WebAssembly module doesn't export (it exports one trivial job,
//   CS-1324). It is checked against the runtime's answers within its own
//   bound (CPU_TOLERANCE). Its cost relative to the runtime's CPU path is
//   "can't tell" until that evaluator is exported and measured.
// - Label collision on the CPU: a stand-in for CS-1328's CPU form, which
//   isn't built. Greedy placement in priority order over a grid index, as
//   MapLibre places labels (its `CollisionIndex` over a `GridIndex`), with
//   no fading and no depth test. Its limits: anchors are already in screen
//   pixels, so there is no per-tick projection; one axis-aligned box per
//   label (no line labels, rotation or glyph boxes); a pan of PAN_PER_TICK
//   pixels a tick stands in for camera motion; boxes partly off screen are
//   culled; the priority sort is outside the timed tick; and it runs on the
//   page's main thread.
//
// Test support: nothing under packages/ imports it.

/** What `largeScene.json` holds (written by the runtime's test). */
export interface LargeSceneFixture {
  features: number;
  tileFeatures: number;
  tiles: number;
  seed: number;
  tolerance: { abs: number; rel: number };
  stride: number;
  outputs: { name: string; lanes: number }[];
  uniforms: number[];
  timeLane: number;
  wgsl: {
    code: string;
    entry: string;
    uniformBinding: number;
    outBinding: number;
    tables: { binding: number; column: string }[];
  };
  samples: number[];
  answers: { time: number; rows: number[][] }[];
}

// ---------------------------------------------------------------- features

/** lowbias32, as `large_scene.rs`'s `hash`. */
export function hash(x: number): number {
  x >>>= 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** A value in [0, 1) with 24 bits: stream `stream` of item `i`. */
export function unit(i: number, stream: number, seed: number): number {
  const key = ((Math.imul(i, 4) + stream) ^ Math.imul(seed, 0x9e3779b1)) >>> 0;
  return (hash(key) >>> 8) / 16_777_216;
}

/** Feature `i`'s height in meters and its pulse's phase, as float32. */
export function feature(i: number, seed: number): [number, number] {
  const u = unit(i, 0, seed);
  return [Math.fround(3 + 297 * u * u * u), Math.fround(unit(i, 1, seed))];
}

/** The scene's columns: `count` features from index 0. */
export function sceneColumns(
  count: number,
  seed: number,
): { height: Float32Array<ArrayBuffer>; phase: Float32Array<ArrayBuffer> } {
  const height = new Float32Array(count);
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [h, p] = feature(i, seed);
    height[i] = h;
    phase[i] = p;
  }
  return { height, phase };
}

// ------------------------------------------------------- style evaluation

const TAU = 2 * Math.PI;
/** The style's pulse rate, in cycles a second. */
const RATE = 0.5;
/**
 * The CPU stand-in's own bound against the runtime's answers: absolute, in
 * the answers' units. Both sides are binary64 math stored as float32, so the
 * GPU's looser tolerance doesn't apply.
 */
export const CPU_TOLERANCE = { abs: 1e-6, rel: 0 } as const;
const LOW = [0.1, 0.4, 0.8] as const;
const HIGH = [1.0, 0.3, 0.05] as const;

/** `ops.rs`'s smoothStep (KHR_interactivity's formula). */
function smoothStep(a: number, b: number, c: number): number {
  const t = Math.min(Math.max((c - Math.min(a, b)) / Math.abs(b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * The style on rows `[from, to)` of the columns, at `time` seconds, into
 * `out` (`stride` floats a row, from `out`'s row 0): color (4 lanes), show,
 * size. Binary64, rounded to float32 where it's stored. `rate` is the
 * pulse's cycles a second (the style's, unless a test mutates it).
 */
export function evaluateRows(
  height: Float32Array,
  phase: Float32Array,
  from: number,
  to: number,
  time: number,
  out: Float32Array,
  stride: number,
  rate: number = RATE,
): void {
  const cycles = time * rate;
  for (let i = from, o = 0; i < to; i++, o += stride) {
    const h = height[i]!;
    const w = smoothStep(10, 250, h);
    const shifted = phase[i]! + cycles;
    const wrapped = shifted - Math.floor(shifted);
    const pulse = 0.5 + Math.sin((wrapped - 0.5) * TAU) * 0.5;
    out[o] = (1 - w) * LOW[0] + w * HIGH[0];
    out[o + 1] = (1 - w) * LOW[1] + w * HIGH[1];
    out[o + 2] = (1 - w) * LOW[2] + w * HIGH[2];
    out[o + 3] = (1 - pulse) * 0.35 + pulse * 1;
    out[o + 4] = h >= 15 ? 1 : 0;
    out[o + 5] = Math.log1p(w) * 2 + pulse * 0.5;
  }
}

/** One tick over the scene, a tile at a time, into `out`. */
export function evaluateScene(
  columns: { height: Float32Array; phase: Float32Array },
  tileFeatures: number,
  time: number,
  out: Float32Array,
  stride: number,
): void {
  const count = columns.height.length;
  for (let from = 0; from < count; from += tileFeatures) {
    const to = Math.min(from + tileFeatures, count);
    evaluateRows(
      columns.height,
      columns.phase,
      from,
      to,
      time,
      out.subarray(from * stride, to * stride),
      stride,
    );
  }
}

/** How far a set of answers is from the runtime's, as `runtimeTree` reads it. */
export interface Agreement {
  compared: number;
  /** Largest error as a fraction of what the tolerance allows (agrees when ≤ 1). */
  worstRatio: number;
  worst: { sample: number; lane: number; got: number; want: number } | null;
}

/**
 * Compares `got(sample, lane)` with the runtime's answers at one time:
 * |got − want| ≤ abs + rel |want|.
 */
export function agreement(
  fixture: LargeSceneFixture,
  answers: LargeSceneFixture["answers"][number],
  got: (sample: number, lane: number) => number | undefined,
  tolerance: { abs: number; rel: number } = fixture.tolerance,
): Agreement {
  const out: Agreement = { compared: 0, worstRatio: 0, worst: null };
  const { abs, rel } = tolerance;
  answers.rows.forEach((row, k) => {
    row.forEach((want, lane) => {
      const value = got(k, lane);
      if (value === undefined) {
        return;
      }
      const err = Math.abs(value - want);
      const ratio = Number.isNaN(err)
        ? Infinity
        : err / (abs + rel * Math.abs(want));
      out.compared++;
      if (out.worst === null || ratio > out.worstRatio) {
        out.worstRatio = Math.max(out.worstRatio, ratio);
        out.worst = { sample: k, lane, got: value, want };
      }
    });
  });
  return out;
}

/**
 * The CPU stand-in's row evaluator against the runtime's answers, at every
 * fixture time, within CPU_TOLERANCE. `rate` mutates the style, for tests.
 */
export function cpuAgreement(
  fixture: LargeSceneFixture,
  rate: number = RATE,
): Agreement {
  const n = fixture.samples.length;
  const height = new Float32Array(n);
  const phase = new Float32Array(n);
  fixture.samples.forEach((i, k) => {
    [height[k], phase[k]] = feature(i, fixture.seed);
  });
  const total: Agreement = { compared: 0, worstRatio: 0, worst: null };
  for (const answers of fixture.answers) {
    const out = new Float32Array(n * fixture.stride);
    evaluateRows(height, phase, 0, n, answers.time, out, fixture.stride, rate);
    const a = agreement(
      fixture,
      answers,
      (k, lane) => out[k * fixture.stride + lane],
      CPU_TOLERANCE,
    );
    total.compared += a.compared;
    if (total.worst === null || a.worstRatio > total.worstRatio) {
      total.worstRatio = a.worstRatio;
      total.worst = a.worst;
    }
  }
  return total;
}

// -------------------------------------------------------------- collision

/** The screen the candidates are placed on, in pixels. */
export const SCREEN = { width: 1920, height: 1080 } as const;
/** The grid index's cell, in pixels. */
export const CELL = 64;
/** Padding around each label, in pixels. */
export const PADDING = 2;
/** The camera's pan per tick, in pixels, so each tick places afresh. */
export const PAN_PER_TICK = 3;

/** Label candidates in placement order (highest priority first). */
export interface Candidates {
  count: number;
  /** Anchor at tick 0 and half extents, in pixels. */
  x: Float32Array;
  y: Float32Array;
  halfWidth: Float32Array;
  halfHeight: Float32Array;
}

/**
 * `count` candidates, generated from their index: most clustered around a
 * few places, as labels in a city are, the rest spread out, each a line of
 * 3 to 18 characters. Sorted by a priority from the same hash, ties by index.
 */
export function candidates(count: number, seed: number): Candidates {
  const centers = [
    [0.3, 0.45],
    [0.62, 0.38],
    [0.5, 0.7],
    [0.8, 0.6],
  ] as const;
  const order = Array.from({ length: count }, (_, i) => i);
  const priority = order.map((i) => unit(i, 3, seed ^ 0x51ed));
  order.sort((a, b) => priority[b]! - priority[a]! || a - b);
  const out: Candidates = {
    count,
    x: new Float32Array(count),
    y: new Float32Array(count),
    halfWidth: new Float32Array(count),
    halfHeight: new Float32Array(count),
  };
  order.forEach((i, k) => {
    const s = seed ^ 0x51ed;
    const u = (stream: number) => unit(i, stream, s);
    const c = centers[Math.floor(u(0) * centers.length)]!;
    const clustered = u(1) < 0.7;
    // A sum of three uniforms, roughly normal around the center.
    const spread = (a: number, b: number, d: number) =>
      (unit(i + count, a, s) +
        unit(i + count, b, s) +
        unit(i + count, d, s) -
        1.5) *
      0.12;
    out.x[k] = clustered
      ? (c[0] + spread(0, 1, 2)) * SCREEN.width
      : u(2) * SCREEN.width;
    out.y[k] = clustered
      ? (c[1] + spread(3, 4, 5)) * SCREEN.height
      : u(3) * SCREEN.height;
    const chars = 3 + Math.floor(unit(i + 2 * count, 0, s) * 16);
    out.halfWidth[k] = (chars * 7 + 8) / 2;
    out.halfHeight[k] = 8;
  });
  return out;
}

/** A grid index of placed boxes, reused across ticks. */
export class CollisionGrid {
  readonly cols = Math.ceil(SCREEN.width / CELL);
  readonly rows = Math.ceil(SCREEN.height / CELL);
  private readonly cells: number[][];
  /** Placed boxes: minX, minY, maxX, maxY. */
  private boxes: Float32Array;
  private placed = 0;

  constructor(capacity: number) {
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    this.boxes = new Float32Array(Math.max(capacity, 1) * 4);
  }

  clear(): void {
    for (const cell of this.cells) {
      cell.length = 0;
    }
    this.placed = 0;
  }

  private span(min: number, max: number, cells: number): [number, number] {
    const a = Math.min(Math.max(Math.floor(min / CELL), 0), cells - 1);
    const b = Math.min(Math.max(Math.floor(max / CELL), 0), cells - 1);
    return [a, b];
  }

  /** Places the box unless it overlaps one placed; true when placed. */
  place(minX: number, minY: number, maxX: number, maxY: number): boolean {
    const [c0, c1] = this.span(minX, maxX, this.cols);
    const [r0, r1] = this.span(minY, maxY, this.rows);
    const b = this.boxes;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        for (const j of this.cells[r * this.cols + c]!) {
          if (
            minX < b[j * 4 + 2]! &&
            maxX > b[j * 4]! &&
            minY < b[j * 4 + 3]! &&
            maxY > b[j * 4 + 1]!
          ) {
            return false;
          }
        }
      }
    }
    const j = this.placed++;
    b.set([minX, minY, maxX, maxY], j * 4);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        this.cells[r * this.cols + c]!.push(j);
      }
    }
    return true;
  }
}

/**
 * One tick's placement: each candidate in order, panned by the tick, culled
 * when its box leaves the screen, placed unless it overlaps one already
 * placed (with padding). Writes 1 or 0 per candidate into `shown` and
 * returns how many it placed.
 */
export function collide(
  c: Candidates,
  tick: number,
  grid: CollisionGrid,
  shown: Uint8Array,
): number {
  grid.clear();
  const dx = (tick * PAN_PER_TICK) % SCREEN.width;
  let placed = 0;
  for (let k = 0; k < c.count; k++) {
    let x = c.x[k]! - dx;
    if (x < 0) {
      x += SCREEN.width;
    }
    const y = c.y[k]!;
    const hw = c.halfWidth[k]! + PADDING;
    const hh = c.halfHeight[k]! + PADDING;
    const minX = x - hw;
    const maxX = x + hw;
    const minY = y - hh;
    const maxY = y + hh;
    const onScreen =
      minX >= 0 && minY >= 0 && maxX <= SCREEN.width && maxY <= SCREEN.height;
    const ok = onScreen && grid.place(minX, minY, maxX, maxY);
    shown[k] = ok ? 1 : 0;
    placed += ok ? 1 : 0;
  }
  return placed;
}
