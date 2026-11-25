import shaderCode from "./surfaceProjection.wgsl?raw";
import type { Harness } from "../lab/harness.ts";

/**
 * Surface projection spike (docs/design/surface-projection.md, section 4;
 * CS-654): which mechanism draws marks (strokes and fills) onto receivers.
 * Raw WebGPU on synthetic data, so it needs no data and no token, and ships
 * nothing.
 */
const TEMPLATE = `
<h1>Surface projection: which mechanism</h1>
<p>
  <b>The decision it informs</b> (CS-654): how marks reach the surfaces they
  lie on. <b>Receiver-side</b>: the receiver's own fragment shader reads the
  marks in its screen bin and evaluates them before lighting, drawn plainly
  and depth first, as the engine's opaque pass draws.
  <b>Projection buffer</b>: a single-sampled depth prepass writes each pixel's
  draw; one binned compute pass rebuilds each pixel's ground point from that
  depth and resolves its marks; the receiver loads its pixel's result before
  lighting. <b>Volumes</b>: as 1.x draws them, a box per stroke segment and an
  exact prism per fill triangle, with no stencil.
  <b>Texture space</b>: the marks are drawn into a slice per terrain tile, as
  imagery is, and the receiver samples its slice.
</p>
<p>
  <b>Data</b> (synthetic): terrain from a sum of sines (about ±150 m) over
  16 km, drawn as tiles of 33 × 33 vertices, chosen as finely as a 256-texel
  slice needs to stay under a pixel a texel, up to 14 levels and 2,048 tiles.
  A 4 km city on it: a street grid (segments of 20 m, 3 px wide, every fifth
  6 px) and four translucent parcels a block. Density 1 is a street every
  100 m; density 4, every 50 m.
  <b>Settings</b>: 1920 × 1080, 4× multisampled and not, 60° vertical field of view,
  reversed infinite depth; bins of 32 × 32 px holding up to 256 marks.
  <b>Costs</b>: GPU time by timestamp queries, the median of 20 runs queued
  back to back after one to warm up. Per tick: receiver-side is the binning
  plus the receiver's extra time over the plain receiver; the projection
  buffer is the binning, the prepass, the resolve and the receiver's extra
  time; texture space is its receiver's extra time, plus a rebuild of its
  slices whenever tiles or marks change. The plain receiver's time is noisy on
  a shared machine, so differences against it are rough.
  <b>Counters</b>: bin entries asked for and dropped, covered pixels each way,
  the receiver's invocations against the pixels resolved, and how sharp the
  slices are.
</p>
<p>The measured size is fixed at 1920 × 1080 whatever the page's width; the canvas only shows it scaled. An uncaptured GPU error or a lost device stops the run and reports it. Query: <code>?inject=gpu-error</code> (a deliberate validation error after the first view, to check that stop), <code>?density=1,4</code>, <code>?samples=4,1</code>, <code>?show=receiver|deferred|volumes|texture</code>, <code>?showView=overview|oblique|street</code>.</p>
<div class="status">Run to measure.</div>
<canvas data-id="canvas" width="1920" height="1080" style="display: block; width: 100%; max-width: 960px; height: auto; aspect-ratio: 16 / 9"></canvas>
<div style="overflow-x: auto"><table data-id="costs"></table></div>
<div style="overflow-x: auto"><table data-id="quality"></table></div>`;

const WIDTH = 1920;
const HEIGHT = 1080;
const FOV_Y = (60 * Math.PI) / 180;
const FOCAL = HEIGHT / 2 / Math.tan(FOV_Y / 2);
const NEAR = 1;
const TILE_PX = 32;
const BIN_CAP = 256;
const MAX_BINS = 4096;
const GRID = 33;
const SLICE_TEXELS = 256;
const CITY = 2000;
const ROOT = 16000;
const MAX_LEVEL = 14;
const MAX_TILES = 2048;
const MAX_SLICES = 1024;
const SEGMENT = 20;
const STATS = 16;
const ITERATIONS = 20;
const ITEM_WORDS = 16;
const BINS_X = Math.ceil(WIDTH / TILE_PX);
const BINS_Y = Math.ceil(HEIGHT / TILE_PX);

type Vec3 = [number, number, number];
type Variant = "receiver" | "deferred" | "volumes" | "texture";

function height(x: number, y: number): number {
  return (
    110 * Math.sin(x * 0.0011) * Math.cos(y * 0.0007) +
    35 * Math.sin(x * 0.0047 + y * 0.0031) +
    8 * Math.sin(x * 0.021) * Math.sin(y * 0.017)
  );
}

const VIEWS: { name: string; eye: Vec3; target: Vec3 }[] = [
  { name: "overview", eye: [0, -500, 4200], target: [0, 0, height(0, 0)] },
  { name: "oblique", eye: [0, -3200, 900], target: [0, 0, height(0, 0)] },
  {
    name: "street",
    eye: [-997, -1950, height(-997, -1950) + 20],
    target: [-997, 2000, height(-997, 2000)],
  },
];

// ---- Matrices (column-major, float64 until uploaded) -----------------------

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

function multiply(a: number[], b: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) {
        s += a[k * 4 + r]! * b[c * 4 + k]!;
      }
      out[c * 4 + r] = s;
    }
  }
  return out;
}

function invert(m: number[]): number[] {
  // Gauss-Jordan on [m | I], rows of the row-major form.
  const a = Array.from({ length: 4 }, (_, r) => [
    ...Array.from({ length: 4 }, (_, c) => m[c * 4 + r]!),
    ...Array.from({ length: 4 }, (_, c) => (c === r ? 1 : 0)),
  ]);
  for (let col = 0; col < 4; col++) {
    let pivot = col;
    for (let r = col + 1; r < 4; r++) {
      if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) {
        pivot = r;
      }
    }
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    const p = a[col]![col]!;
    for (let c = 0; c < 8; c++) {
      a[col]![c]! /= p;
    }
    for (let r = 0; r < 4; r++) {
      if (r !== col) {
        const f = a[r]![col]!;
        for (let c = 0; c < 8; c++) {
          a[r]![c]! -= f * a[col]![c]!;
        }
      }
    }
  }
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[c * 4 + r] = a[r]![4 + c]!;
    }
  }
  return out;
}

/** Camera-relative view and projection: reversed, infinite. */
function viewProjection(eye: Vec3, target: Vec3): number[] {
  const f = norm(sub(target, eye));
  const r = norm(cross(f, [0, 0, 1]));
  const u = cross(r, f);
  const view = [
    r[0],
    u[0],
    -f[0],
    0,
    r[1],
    u[1],
    -f[1],
    0,
    r[2],
    u[2],
    -f[2],
    0,
    0,
    0,
    0,
    1,
  ];
  const t = 1 / Math.tan(FOV_Y / 2);
  const proj = [
    t / (WIDTH / HEIGHT),
    0,
    0,
    0,
    0,
    t,
    0,
    0,
    0,
    0,
    0,
    -1,
    0,
    0,
    NEAR,
    0,
  ];
  return multiply(proj, view);
}

/** Left, right, bottom, top and near planes (camera-relative). */
function planes(m: number[]): number[][] {
  const row = (r: number) => [m[r]!, m[4 + r]!, m[8 + r]!, m[12 + r]!];
  const [x, y, z, w] = [row(0), row(1), row(2), row(3)];
  const add = (a: number[], b: number[], s: number) =>
    a.map((v, i) => v + s * b[i]!);
  return [
    add(w, x, 1),
    add(w, x, -1),
    add(w, y, 1),
    add(w, y, -1),
    add(w, z, -1),
  ];
}

// ---- Terrain tiles ---------------------------------------------------------

interface TileSel {
  x: number;
  y: number;
  size: number;
  level: number;
}

const H_MIN = -160;
const H_MAX = 160;

function distanceToTile(t: TileSel, eye: Vec3): number {
  const dx = Math.max(t.x - eye[0], 0, eye[0] - (t.x + t.size));
  const dy = Math.max(t.y - eye[1], 0, eye[1] - (t.y + t.size));
  const dz = Math.max(H_MIN - eye[2], 0, eye[2] - H_MAX);
  return Math.hypot(dx, dy, dz);
}

function tileVisible(t: TileSel, eye: Vec3, ps: number[][]): boolean {
  for (const p of ps) {
    const px = (p[0]! >= 0 ? t.x + t.size : t.x) - eye[0];
    const py = (p[1]! >= 0 ? t.y + t.size : t.y) - eye[1];
    const pz = (p[2]! >= 0 ? H_MAX : H_MIN) - eye[2];
    if (p[0]! * px + p[1]! * py + p[2]! * pz + p[3]! < 0) {
      return false;
    }
  }
  return true;
}

/** Tiles as fine as a slice needs (a texel at most a pixel), breadth first, within the budget. */
function selectTiles(
  eye: Vec3,
  ps: number[][],
): { tiles: TileSel[]; capped: boolean } {
  let current: TileSel[] = [
    { x: -ROOT / 2, y: -ROOT / 2, size: ROOT, level: 0 },
  ];
  const leaves: TileSel[] = [];
  let total = 1;
  let capped = false;
  while (current.length > 0) {
    const next: TileSel[] = [];
    for (const t of current) {
      if (!tileVisible(t, eye, ps)) {
        total--;
        continue;
      }
      const texelPx =
        ((t.size / SLICE_TEXELS) * FOCAL) / Math.max(distanceToTile(t, eye), 1);
      if (texelPx > 1 && t.level < MAX_LEVEL) {
        if (total + 3 <= MAX_TILES) {
          const h = t.size / 2;
          for (const [ox, oy] of [
            [0, 0],
            [h, 0],
            [0, h],
            [h, h],
          ] as const) {
            next.push({
              x: t.x + ox,
              y: t.y + oy,
              size: h,
              level: t.level + 1,
            });
          }
          total += 3;
          continue;
        }
        capped = true;
      }
      leaves.push(t);
    }
    current = next;
  }
  leaves.sort((a, b) => distanceToTile(a, eye) - distanceToTile(b, eye));
  return { tiles: leaves, capped };
}

// ---- The city --------------------------------------------------------------

interface City {
  words: ArrayBuffer;
  count: number;
  /** Per mark: min x, min y, max x, max y, half width (pixels). */
  bounds: Float64Array;
}

function city(density: number): City {
  const spacing = 100 / Math.sqrt(density);
  const n = Math.round((2 * CITY) / spacing);
  const marks: number[][] = [];
  let record = 0;
  const zRange = (
    lo: [number, number],
    hi: [number, number],
  ): [number, number] => {
    let zmin = Infinity;
    let zmax = -Infinity;
    for (let i = 0; i <= 2; i++) {
      for (let j = 0; j <= 2; j++) {
        const z = height(
          lo[0] + ((hi[0] - lo[0]) * i) / 2,
          lo[1] + ((hi[1] - lo[1]) * j) / 2,
        );
        zmin = Math.min(zmin, z);
        zmax = Math.max(zmax, z);
      }
    }
    return [zmin - 12, zmax + 12];
  };
  // Streets: one record per street, of 20 m segments.
  for (let axis = 0; axis < 2; axis++) {
    for (let k = 0; k <= n; k++) {
      const c = -CITY + k * spacing;
      const major = k % 5 === 0;
      const color = major ? [0.95, 0.78, 0.3, 1] : [0.92, 0.92, 0.9, 1];
      for (let s = 0; s < (2 * CITY) / SEGMENT; s++) {
        const a = -CITY + s * SEGMENT;
        const p0: [number, number] = axis === 0 ? [c, a] : [a, c];
        const p1: [number, number] =
          axis === 0 ? [c, a + SEGMENT] : [a + SEGMENT, c];
        const [z0, z1] = zRange(
          [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1])],
          [Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])],
        );
        marks.push([
          ...p0,
          ...p1,
          0,
          0,
          z0,
          z1,
          0,
          major ? 3 : 1.5,
          record,
          0,
          ...color,
        ]);
      }
      record++;
    }
  }
  // Blocks: four translucent parcels each, two triangles a parcel.
  const inset = spacing * 0.08;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x0 = -CITY + i * spacing + inset;
      const y0 = -CITY + j * spacing + inset;
      const half = (spacing - 2 * inset) / 2;
      for (let q = 0; q < 4; q++) {
        const ax = x0 + (q & 1) * half + 1;
        const ay = y0 + (q >> 1) * half + 1;
        const bx = ax + half - 2;
        const by = ay + half - 2;
        const hue = ((i * 7 + j * 13 + q * 5) % 6) / 6;
        const color = [
          0.5 + 0.4 * Math.cos(2 * Math.PI * hue),
          0.5 + 0.4 * Math.cos(2 * Math.PI * (hue + 1 / 3)),
          0.5 + 0.4 * Math.cos(2 * Math.PI * (hue + 2 / 3)),
          0.45,
        ];
        const [z0, z1] = zRange([ax, ay], [bx, by]);
        // Counterclockwise; the diagonal is interior (edge bits 1, 2, 4).
        marks.push([ax, ay, bx, ay, bx, by, z0, z1, 1, 0, record, 3, ...color]);
        marks.push([ax, ay, bx, by, ax, by, z0, z1, 1, 0, record, 6, ...color]);
        record++;
      }
    }
  }
  const words = new ArrayBuffer(marks.length * ITEM_WORDS * 4);
  const f = new Float32Array(words);
  const u = new Uint32Array(words);
  const bounds = new Float64Array(marks.length * 5);
  marks.forEach((m, i) => {
    const o = i * ITEM_WORDS;
    for (let k = 0; k < 8; k++) {
      f[o + k] = m[k]!;
    }
    u[o + 8] = m[8]!;
    f[o + 9] = m[9]!;
    u[o + 10] = m[10]!;
    u[o + 11] = m[11]!;
    for (let k = 0; k < 4; k++) {
      f[o + 12 + k] = m[12 + k]!;
    }
    const xs = m[8] === 0 ? [m[0]!, m[2]!] : [m[0]!, m[2]!, m[4]!];
    const ys = m[8] === 0 ? [m[1]!, m[3]!] : [m[1]!, m[3]!, m[5]!];
    bounds.set(
      [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
        m[9]!,
      ],
      i * 5,
    );
  });
  return { words, count: marks.length, bounds };
}

// ---- GPU -------------------------------------------------------------------

type Ts = { set: GPUQuerySet; begin: number; end: number } | undefined;
const both = (ts: Ts) =>
  ts && {
    querySet: ts.set,
    beginningOfPassWriteIndex: ts.begin,
    endOfPassWriteIndex: ts.end,
  };
const first = (ts: Ts) =>
  ts && { querySet: ts.set, beginningOfPassWriteIndex: ts.begin };
const last = (ts: Ts) =>
  ts && { querySet: ts.set, endOfPassWriteIndex: ts.end };

const median = (values: number[]) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : Number.NaN;
};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface CostRow {
  samples: number;
  density: number;
  view: string;
  marks: number;
  tiles: number;
  tilesCapped: boolean;
  slices: number;
  sliceMiB: number;
  /** GPU ms, medians. */
  receiverBase: number;
  binning: number;
  receiverMarks: number;
  deferredPass: number;
  volumesPass: number;
  sliceBuild: number;
  receiverSliced: number;
  /** The engine's order: a depth-only draw, then shading where that depth is. */
  baseDepthFirst: number;
  receiverDepthFirst: number;
  /** The single-sampled depth prepass with its draw index, and the receivers' load of the buffer. */
  prepassPass: number;
  applyPass: number;
  /** GPU ms per tick, derived. */
  perTick: {
    receiver: number;
    receiverDepthFirst: number;
    deferred: number;
    projectionBuffer: number;
    volumes: number;
    texture: number;
    /** Not per tick: a rebuild of every slice, when tiles or marks change. */
    textureRebuild: number;
  };
}

interface QualityRow {
  samples: number;
  density: number;
  view: string;
  binEntries: number;
  binDropped: number;
  fullestBin: number;
  receiverCovered: number;
  deferredCovered: number;
  /** Receiver-side fragment invocations, and deferred pixels with ground: their ratio is the receiver's shading rate. */
  receiverInvocations: number;
  deferredGround: number;
  /** Shares of the city's receiver pixels the texture-space slices draw. */
  magnified: number;
  minified: number;
  widthOff: number;
  unsliced: number;
}

class Spike {
  readonly device: GPUDevice;
  readonly timestamps: boolean;
  readonly adapter: string;
  readonly module: GPUShaderModule;
  readonly pipelines: Record<string, GPURenderPipeline | GPUComputePipeline>;
  readonly viewBuf: GPUBuffer;
  readonly statsBuf: GPUBuffer;
  readonly binCountBuf: GPUBuffer;
  readonly binItemsBuf: GPUBuffer;
  readonly gridIndex: GPUBuffer;
  readonly colorMs: GPUTexture;
  readonly depthMs: GPUTexture;
  readonly resolved: GPUTexture;
  readonly out: GPUTexture;
  readonly prepassDepth: GPUTexture;
  readonly prepassDraw: GPUTexture;
  readonly sampler: GPUSampler;
  readonly samples: number;
  /** Throws if the device reported an error: checked between a timing's warm-up and its timed runs. */
  checkGpu: () => void = () => {};
  itemBuf: GPUBuffer | undefined;
  itemCount = 0;
  tileBuf: GPUBuffer | undefined;
  tileCount = 0;
  slices: GPUTexture | undefined;
  sliceCount = 0;
  sliceInfoBuf: GPUBuffer | undefined;
  sliceItemsBuf: GPUBuffer | undefined;
  sliceOfBuf: GPUBuffer | undefined;
  sliceRanges: [number, number][] = [];

  constructor(
    device: GPUDevice,
    adapter: string,
    timestamps: boolean,
    format: GPUTextureFormat,
    samples: number,
  ) {
    this.device = device;
    this.samples = samples;
    this.adapter = adapter;
    this.timestamps = timestamps;
    this.module = device.createShaderModule({
      label: "surfaceProjection",
      // Unmultisampled, the depth the deferred passes read is a plain texture.
      code:
        samples === 1
          ? shaderCode.replace(
              "texture_depth_multisampled_2d",
              "texture_depth_2d",
            )
          : shaderCode,
    });
    const premultiplied: GPUBlendState = {
      color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
      alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
    };
    const terrain = (fs: string): GPURenderPipeline =>
      device.createRenderPipeline({
        label: fs,
        layout: "auto",
        vertex: { module: this.module, entryPoint: "vsTerrain" },
        fragment: {
          module: this.module,
          entryPoint: fs,
          targets: [{ format: "rgba16float" }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: {
          format: "depth32float",
          depthWriteEnabled: true,
          depthCompare: "greater",
        },
        multisample: { count: samples },
      });
    // Shading where the depth-only draw left its depth, as the engine's opaque pass does.
    const equal = (fs: string): GPURenderPipeline =>
      device.createRenderPipeline({
        label: `${fs} (equal)`,
        layout: "auto",
        vertex: { module: this.module, entryPoint: "vsTerrain" },
        fragment: {
          module: this.module,
          entryPoint: fs,
          targets: [{ format: "rgba16float" }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: {
          format: "depth32float",
          depthWriteEnabled: false,
          depthCompare: "equal",
        },
        multisample: { count: samples },
      });
    const compute = (entryPoint: string): GPUComputePipeline =>
      device.createComputePipeline({
        label: entryPoint,
        layout: "auto",
        compute: { module: this.module, entryPoint },
      });
    this.pipelines = {
      base: terrain("fsBase"),
      apply: terrain("fsApply"),
      depthOnly: device.createRenderPipeline({
        label: "depth only",
        layout: "auto",
        vertex: { module: this.module, entryPoint: "vsTerrain" },
        // The pass has a color target, so the pipeline names it, writing nothing.
        fragment: {
          module: this.module,
          entryPoint: "fsBase",
          targets: [{ format: "rgba16float", writeMask: 0 }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: {
          format: "depth32float",
          depthWriteEnabled: true,
          depthCompare: "greater",
        },
        multisample: { count: samples },
      }),
      baseEqual: equal("fsBase"),
      receiverEqual: equal("fsReceiver"),
      receiverEqualCount: equal("fsReceiverCount"),
      prepass: device.createRenderPipeline({
        label: "prepass",
        layout: "auto",
        vertex: { module: this.module, entryPoint: "vsTerrain" },
        fragment: {
          module: this.module,
          entryPoint: "fsPrepass",
          targets: [{ format: "r32uint" }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: {
          format: "depth32float",
          depthWriteEnabled: true,
          depthCompare: "greater",
        },
      }),
      receiver: terrain("fsReceiver"),
      receiverCount: terrain("fsReceiverCount"),
      sliced: terrain("fsSliced"),
      slicedCount: terrain("fsSlicedCount"),
      bin: compute("binMarks"),
      binCount: compute("binMarksCount"),
      sort: compute("sortBins"),
      resolve: compute("resolveMarks"),
      resolveCount: compute("resolveMarksCount"),
      volume: device.createRenderPipeline({
        label: "volumes",
        layout: "auto",
        vertex: { module: this.module, entryPoint: "vsVolume" },
        fragment: {
          module: this.module,
          entryPoint: "fsVolume",
          targets: [{ format: "rgba16float", blend: premultiplied }],
        },
        primitive: { topology: "triangle-list", cullMode: "front" },
      }),
      slice: device.createRenderPipeline({
        label: "slices",
        layout: "auto",
        vertex: { module: this.module, entryPoint: "vsSlice" },
        fragment: {
          module: this.module,
          entryPoint: "fsSlice",
          targets: [{ format: "rgba8unorm", blend: premultiplied }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
      }),
      blit: device.createRenderPipeline({
        label: "blit",
        layout: "auto",
        vertex: { module: this.module, entryPoint: "vsBlit" },
        fragment: {
          module: this.module,
          entryPoint: "fsBlit",
          targets: [{ format }],
        },
      }),
    };
    const usage =
      GPUBufferUsage.STORAGE |
      GPUBufferUsage.COPY_DST |
      GPUBufferUsage.COPY_SRC;
    this.viewBuf = device.createBuffer({
      size: 192,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.statsBuf = device.createBuffer({ size: STATS * 4, usage });
    this.binCountBuf = device.createBuffer({ size: MAX_BINS * 4, usage });
    this.binItemsBuf = device.createBuffer({
      size: MAX_BINS * BIN_CAP * 4,
      usage,
    });
    const indices: number[] = [];
    for (let j = 0; j < GRID - 1; j++) {
      for (let i = 0; i < GRID - 1; i++) {
        const v = j * GRID + i;
        indices.push(v, v + 1, v + GRID, v + 1, v + GRID + 1, v + GRID);
      }
    }
    this.gridIndex = device.createBuffer({
      size: indices.length * 2,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.gridIndex, 0, new Uint16Array(indices));
    const size = { width: WIDTH, height: HEIGHT };
    this.colorMs = device.createTexture({
      size,
      format: "rgba16float",
      sampleCount: samples,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.depthMs = device.createTexture({
      size,
      format: "depth32float",
      sampleCount: samples,
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.resolved = device.createTexture({
      size,
      format: "rgba16float",
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.out = device.createTexture({
      size,
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.prepassDepth = device.createTexture({
      size,
      format: "depth32float",
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.prepassDraw = device.createTexture({
      size,
      format: "r32uint",
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sampler = device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
    });
  }

  /** The bindings `name`'s pipeline uses (see the module's binding list). */
  group(name: string, blitSource?: GPUTexture): GPUBindGroup {
    const used: Record<string, number[]> = {
      base: [0, 1],
      apply: [0, 1, 18, 19],
      depthOnly: [0, 1],
      baseEqual: [0, 1],
      receiverEqual: [0, 1, 2, 6, 7],
      receiverEqualCount: [0, 1, 2, 5, 6, 7],
      prepass: [0, 1],
      receiver: [0, 1, 2, 6, 7],
      receiverCount: [0, 1, 2, 5, 6, 7],
      sliced: [0, 1, 11, 12],
      slicedCount: [0, 1, 5, 11, 12, 13],
      bin: [0, 2, 3, 4, 5],
      binCount: [0, 2, 3, 4, 5],
      sort: [3, 4],
      resolve: [0, 2, 5, 6, 7, 9, 10, 17],
      resolveCount: [0, 2, 5, 6, 7, 9, 10, 17],
      volume: [0, 2, 8],
      slice: [2, 13, 14, 15],
      blit: [16],
    };
    const resource = (b: number): GPUBindingResource => {
      switch (b) {
        case 0:
          return { buffer: this.viewBuf };
        case 1:
          return { buffer: this.tileBuf! };
        case 2:
          return { buffer: this.itemBuf! };
        case 3:
        case 6:
          return { buffer: this.binCountBuf };
        case 4:
        case 7:
          return { buffer: this.binItemsBuf };
        case 5:
          return { buffer: this.statsBuf };
        case 8:
          return this.depthMs.createView();
        case 9:
          return this.resolved.createView();
        case 10:
          return this.out.createView();
        case 11:
          return this.slices!.createView({ dimension: "2d-array" });
        case 12:
          return this.sampler;
        case 13:
          return { buffer: this.sliceInfoBuf! };
        case 14:
          return { buffer: this.sliceItemsBuf! };
        case 15:
          return { buffer: this.sliceOfBuf! };
        case 17:
          return this.prepassDepth.createView();
        case 18:
          return this.out.createView();
        case 19:
          return this.prepassDraw.createView();
        default:
          return blitSource!.createView();
      }
    };
    return this.device.createBindGroup({
      layout: this.pipelines[name]!.getBindGroupLayout(0),
      entries: used[name]!.map((binding) => ({
        binding,
        resource: resource(binding),
      })),
    });
  }

  storage(data: ArrayBuffer | ArrayBufferView, old?: GPUBuffer): GPUBuffer {
    old?.destroy();
    const bytes = data.byteLength;
    const buffer = this.device.createBuffer({
      size: Math.max(16, Math.ceil(bytes / 16) * 16),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    if (bytes > 0) {
      this.device.queue.writeBuffer(buffer, 0, data as ArrayBuffer);
    }
    return buffer;
  }

  setCity(c: City): void {
    this.itemBuf = this.storage(c.words, this.itemBuf);
    this.itemCount = c.count;
  }

  setView(
    eye: Vec3,
    target: Vec3,
    c: City,
  ): { tiles: number; capped: boolean } {
    const vp = viewProjection(eye, target);
    const words = new ArrayBuffer(192);
    const f = new Float32Array(words);
    const u = new Uint32Array(words);
    f.set(vp, 0);
    f.set(invert(vp), 16);
    f.set([...eye, FOCAL], 32);
    f.set([WIDTH, HEIGHT, BINS_X, BINS_Y], 36);
    const sun = norm([0.4, -0.5, 0.75]);
    f.set([...sun, 0], 40);
    u.set([this.itemCount, 0, 0, 0], 44);
    this.device.queue.writeBuffer(this.viewBuf, 0, words);

    const { tiles, capped } = selectTiles(eye, planes(vp));
    // Slices for the tiles in the city, nearest first, up to the cap.
    const tileWords = new ArrayBuffer(tiles.length * 16);
    const tf = new Float32Array(tileWords);
    const ti = new Int32Array(tileWords);
    const info: number[] = [];
    const lists: number[][] = [];
    const grid = cityGrid(c);
    tiles.forEach((t, k) => {
      tf.set([t.x, t.y, t.size], k * 4);
      const inCity =
        t.x < CITY &&
        t.x + t.size > -CITY &&
        t.y < CITY &&
        t.y + t.size > -CITY;
      if (
        !inCity ||
        info.length / 4 >=
          Math.min(MAX_SLICES, this.device.limits.maxTextureArrayLayers)
      ) {
        ti[k * 4 + 3] = -1;
        return;
      }
      const s = info.length / 4;
      ti[k * 4 + 3] = s;
      const center: Vec3 = [
        t.x + t.size / 2,
        t.y + t.size / 2,
        height(t.x + t.size / 2, t.y + t.size / 2),
      ];
      const mpp = Math.hypot(...sub(center, eye)) / FOCAL;
      info.push(t.x, t.y, t.size, mpp);
      lists.push(
        grid.within(t, (halfWidth) => halfWidth * mpp + t.size / SLICE_TEXELS),
      );
    });
    this.tileBuf = this.storage(tileWords, this.tileBuf);
    this.tileCount = tiles.length;
    this.sliceCount = info.length / 4;
    this.slices?.destroy();
    this.slices = this.device.createTexture({
      size: {
        width: SLICE_TEXELS,
        height: SLICE_TEXELS,
        depthOrArrayLayers: Math.max(1, this.sliceCount),
      },
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sliceInfoBuf = this.storage(new Float32Array(info), this.sliceInfoBuf);
    const items: number[] = [];
    const of: number[] = [];
    this.sliceRanges = lists.map((list, s) => {
      const start = items.length;
      items.push(...list);
      for (let i = 0; i < list.length; i++) {
        of.push(s);
      }
      return [start, list.length];
    });
    this.sliceItemsBuf = this.storage(
      new Uint32Array(items),
      this.sliceItemsBuf,
    );
    this.sliceOfBuf = this.storage(new Uint32Array(of), this.sliceOfBuf);
    return { tiles: tiles.length, capped };
  }

  terrain(enc: GPUCommandEncoder, name: string, ts: Ts): void {
    const pass = enc.beginRenderPass({
      colorAttachments: [this.colorAttachment()],
      depthStencilAttachment: {
        view: this.depthMs.createView(),
        depthLoadOp: "clear",
        depthClearValue: 0,
        depthStoreOp: "store",
      },
      timestampWrites: both(ts),
    });
    pass.setPipeline(this.pipelines[name] as GPURenderPipeline);
    pass.setBindGroup(0, this.group(name));
    pass.setIndexBuffer(this.gridIndex, "uint16");
    pass.drawIndexed((GRID - 1) * (GRID - 1) * 6, this.tileCount);
    pass.end();
  }

  /** The scene's color: multisampled and resolved, or the resolved target itself when unmultisampled. */
  colorAttachment(): GPURenderPassColorAttachment {
    const clearValue = { r: 0.55, g: 0.65, b: 0.8, a: 1 };
    return this.samples === 1
      ? {
          view: this.resolved.createView(),
          loadOp: "clear",
          clearValue,
          storeOp: "store",
        }
      : {
          view: this.colorMs.createView(),
          resolveTarget: this.resolved.createView(),
          loadOp: "clear",
          clearValue,
          storeOp: "discard",
        };
  }

  /** A depth-only draw, then `name` where that depth is, in one pass. */
  terrainDepthFirst(enc: GPUCommandEncoder, name: string, ts: Ts): void {
    const pass = enc.beginRenderPass({
      colorAttachments: [this.colorAttachment()],
      depthStencilAttachment: {
        view: this.depthMs.createView(),
        depthLoadOp: "clear",
        depthClearValue: 0,
        depthStoreOp: "store",
      },
      timestampWrites: both(ts),
    });
    pass.setIndexBuffer(this.gridIndex, "uint16");
    for (const pipeline of ["depthOnly", name]) {
      pass.setPipeline(this.pipelines[pipeline] as GPURenderPipeline);
      pass.setBindGroup(0, this.group(pipeline));
      pass.drawIndexed((GRID - 1) * (GRID - 1) * 6, this.tileCount);
    }
    pass.end();
  }

  /** The single-sampled depth prepass, with each pixel's draw. */
  prepass(enc: GPUCommandEncoder, ts: Ts): void {
    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: this.prepassDraw.createView(),
          loadOp: "clear",
          clearValue: { r: 0xffffffff, g: 0, b: 0, a: 0 },
          storeOp: "store",
        },
      ],
      depthStencilAttachment: {
        view: this.prepassDepth.createView(),
        depthLoadOp: "clear",
        depthClearValue: 0,
        depthStoreOp: "store",
      },
      timestampWrites: both(ts),
    });
    pass.setPipeline(this.pipelines.prepass as GPURenderPipeline);
    pass.setBindGroup(0, this.group("prepass"));
    pass.setIndexBuffer(this.gridIndex, "uint16");
    pass.drawIndexed((GRID - 1) * (GRID - 1) * 6, this.tileCount);
    pass.end();
  }

  bin(enc: GPUCommandEncoder, ts: Ts, count = false): void {
    enc.clearBuffer(this.binCountBuf);
    const binning = enc.beginComputePass({ timestampWrites: first(ts) });
    const name = count ? "binCount" : "bin";
    binning.setPipeline(this.pipelines[name] as GPUComputePipeline);
    binning.setBindGroup(0, this.group(name));
    binning.dispatchWorkgroups(Math.ceil(this.itemCount / 64));
    binning.end();
    const sorting = enc.beginComputePass({ timestampWrites: last(ts) });
    sorting.setPipeline(this.pipelines.sort as GPUComputePipeline);
    sorting.setBindGroup(0, this.group("sort"));
    sorting.dispatchWorkgroups(BINS_X * BINS_Y);
    sorting.end();
  }

  deferred(enc: GPUCommandEncoder, ts: Ts, count = false): void {
    const name = count ? "resolveCount" : "resolve";
    const pass = enc.beginComputePass({ timestampWrites: both(ts) });
    pass.setPipeline(this.pipelines[name] as GPUComputePipeline);
    pass.setBindGroup(0, this.group(name));
    pass.dispatchWorkgroups(Math.ceil(WIDTH / 8), Math.ceil(HEIGHT / 8));
    pass.end();
  }

  volumes(enc: GPUCommandEncoder, ts: Ts): void {
    const pass = enc.beginRenderPass({
      colorAttachments: [
        { view: this.resolved.createView(), loadOp: "load", storeOp: "store" },
      ],
      timestampWrites: both(ts),
    });
    pass.setPipeline(this.pipelines.volume as GPURenderPipeline);
    pass.setBindGroup(0, this.group("volume"));
    pass.draw(36, this.itemCount);
    pass.end();
  }

  buildSlices(enc: GPUCommandEncoder, ts: Ts): void {
    const group = this.group("slice");
    this.sliceRanges.forEach(([start, count], s) => {
      const pass = enc.beginRenderPass({
        colorAttachments: [
          {
            view: this.slices!.createView({
              dimension: "2d",
              baseArrayLayer: s,
              arrayLayerCount: 1,
            }),
            loadOp: "clear",
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            storeOp: "store",
          },
        ],
        // The first pass writes the beginning, the last the end; a pass
        // between them writes none (WebGPU refuses an empty one).
        timestampWrites:
          ts && (s === 0 || s === this.sliceRanges.length - 1)
            ? {
                querySet: ts.set,
                ...(s === 0 ? { beginningOfPassWriteIndex: ts.begin } : {}),
                ...(s === this.sliceRanges.length - 1
                  ? { endOfPassWriteIndex: ts.end }
                  : {}),
              }
            : undefined,
      });
      if (count > 0) {
        pass.setPipeline(this.pipelines.slice as GPURenderPipeline);
        pass.setBindGroup(0, group);
        pass.draw(6, count, 0, start);
      }
      pass.end();
    });
  }

  /** GPU ms of `encode`: the median of ITERATIONS queued back to back, after one to warm up. */
  async time(
    encode: (enc: GPUCommandEncoder, ts: Ts) => void,
  ): Promise<number> {
    const { device } = this;
    const warm = device.createCommandEncoder();
    encode(warm, undefined);
    device.queue.submit([warm.finish()]);
    await device.queue.onSubmittedWorkDone();
    this.checkGpu();
    if (!this.timestamps) {
      return Number.NaN;
    }
    const set = device.createQuerySet({
      type: "timestamp",
      count: 2 * ITERATIONS,
    });
    const resolve = device.createBuffer({
      size: 16 * ITERATIONS,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const staging = device.createBuffer({
      size: 16 * ITERATIONS,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const enc = device.createCommandEncoder();
    for (let i = 0; i < ITERATIONS; i++) {
      encode(enc, { set, begin: 2 * i, end: 2 * i + 1 });
    }
    enc.resolveQuerySet(set, 0, 2 * ITERATIONS, resolve, 0);
    enc.copyBufferToBuffer(resolve, 0, staging, 0, 16 * ITERATIONS);
    device.queue.submit([enc.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const t = new BigUint64Array(staging.getMappedRange().slice(0));
    staging.unmap();
    const ms: number[] = [];
    for (let i = 0; i < ITERATIONS; i++) {
      ms.push(Number(t[2 * i + 1]! - t[2 * i]!) / 1e6);
    }
    set.destroy();
    resolve.destroy();
    staging.destroy();
    return median(ms);
  }

  async readStats(): Promise<Uint32Array> {
    const staging = this.device.createBuffer({
      size: STATS * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(this.statsBuf, 0, staging, 0, STATS * 4);
    this.device.queue.submit([enc.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const out = new Uint32Array(staging.getMappedRange().slice(0));
    staging.unmap();
    staging.destroy();
    return out;
  }

  /** Draws `variant` and shows it on `context`. */
  show(variant: Variant, context: GPUCanvasContext): void {
    const enc = this.device.createCommandEncoder();
    let source = this.resolved;
    if (variant === "receiver") {
      this.bin(enc, undefined);
      this.terrain(enc, "receiver", undefined);
    } else if (variant === "deferred") {
      this.bin(enc, undefined);
      this.terrain(enc, "base", undefined);
      this.prepass(enc, undefined);
      this.deferred(enc, undefined);
      source = this.out;
    } else if (variant === "volumes") {
      this.terrain(enc, "base", undefined);
      this.volumes(enc, undefined);
    } else {
      this.buildSlices(enc, undefined);
      this.terrain(enc, "sliced", undefined);
    }
    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    pass.setPipeline(this.pipelines.blit as GPURenderPipeline);
    pass.setBindGroup(0, this.group("blit", source));
    pass.draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}

/** Marks by 100 m cells, to find a tile's marks without testing all of them. */
function cityGrid(c: City) {
  const cell = 100;
  const side = Math.ceil((2 * CITY) / cell) + 2;
  const cells: number[][] = Array.from({ length: side * side }, () => []);
  const index = (v: number) =>
    Math.min(side - 1, Math.max(0, Math.floor((v + CITY) / cell) + 1));
  for (let i = 0; i < c.count; i++) {
    const b = c.bounds.subarray(i * 5, i * 5 + 4);
    for (let y = index(b[1]!); y <= index(b[3]!); y++) {
      for (let x = index(b[0]!); x <= index(b[2]!); x++) {
        cells[y * side + x]!.push(i);
      }
    }
  }
  const stamp = new Uint32Array(c.count);
  let pass = 0;
  return {
    /** The marks whose footprint, padded by `pad(halfWidth)` meters, meets tile `t`. */
    within(t: TileSel, pad: (halfWidth: number) => number): number[] {
      pass++;
      const out: number[] = [];
      for (let y = index(t.y - cell); y <= index(t.y + t.size + cell); y++) {
        for (let x = index(t.x - cell); x <= index(t.x + t.size + cell); x++) {
          for (const i of cells[y * side + x]!) {
            if (stamp[i] === pass) {
              continue;
            }
            stamp[i] = pass;
            const o = i * 5;
            const p = pad(c.bounds[o + 4]!);
            if (
              c.bounds[o]! - p < t.x + t.size &&
              c.bounds[o + 2]! + p > t.x &&
              c.bounds[o + 1]! - p < t.y + t.size &&
              c.bounds[o + 3]! + p > t.y
            ) {
              out.push(i);
            }
          }
        }
      }
      return out.sort((a, b) => a - b);
    },
  };
}

const round = (x: number, digits = 3) =>
  Number.isFinite(x) ? Number(x.toFixed(digits)) : Number.NaN;
const share = (n: number, of: number) => (of > 0 ? round(n / of, 4) : 0);

function table(el: HTMLTableElement, rows: Record<string, unknown>[]): void {
  el.replaceChildren();
  if (rows.length === 0) {
    return;
  }
  const head = el.createTHead().insertRow();
  for (const key of Object.keys(rows[0]!)) {
    const th = document.createElement("th");
    th.textContent = key;
    head.append(th);
  }
  const body = el.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of Object.values(row)) {
      tr.insertCell().textContent =
        typeof value === "object" ? JSON.stringify(value) : String(value);
    }
  }
}

export const harness: Harness = {
  mount(root, params) {
    root.innerHTML = TEMPLATE;
    const $ = <T extends Element = HTMLElement>(id: string) =>
      root.querySelector<T>(`[data-id="${id}"]`)!;
    const status = root.querySelector<HTMLElement>(".status")!;
    const densities = (params.get("density") ?? "1,4")
      .split(",")
      .map(Number)
      .filter((d) => d > 0);
    const sampleCounts = (params.get("samples") ?? "4,1")
      .split(",")
      .map(Number)
      .filter((n) => n === 1 || n === 4);
    const showVariant = (params.get("show") ?? "receiver") as Variant;
    const showView = params.get("showView") ?? "oblique";
    const inject = params.get("inject");
    let device: GPUDevice | undefined;

    async function run() {
      const adapter = await navigator.gpu?.requestAdapter({
        powerPreference: "high-performance",
      });
      if (!adapter) {
        throw new Error("no WebGPU adapter");
      }
      const timestamps = adapter.features.has("timestamp-query");
      device?.destroy();
      device = await adapter.requestDevice({
        requiredFeatures: timestamps ? ["timestamp-query"] : [],
        requiredLimits: {
          maxTextureArrayLayers: Math.min(
            adapter.limits.maxTextureArrayLayers,
            2048,
          ),
        },
      });
      let gpuError: string | undefined;
      device.addEventListener("uncapturederror", (e) => {
        gpuError ??= (e as GPUUncapturedErrorEvent).error.message;
        console.error("[surfaceProjection] GPU error:", gpuError);
      });
      const lost = device.lost.then((info) => {
        gpuError ??= `device lost: ${info.message}`;
      });
      void lost;
      // AGENTS.md, GPU safety: on a GPU error or a lost device, stop and report;
      // never measure on.
      const stopOnError = (where: string) => {
        if (gpuError) {
          status.textContent = `Stopped at ${where}: GPU error: ${gpuError}`;
          throw new Error(`surfaceProjection stopped at ${where}: ${gpuError}`);
        }
      };
      const canvas = $<HTMLCanvasElement>("canvas");
      const context = canvas.getContext("webgpu")!;
      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({ device, format, alphaMode: "opaque" });
      const info = adapter.info;
      const name =
        `${info.vendor} ${info.architecture} ${info.description}`.trim();
      const costs: CostRow[] = [];
      const quality: QualityRow[] = [];
      let shown = false;
      let where = "setup";
      const checkWhere = () => stopOnError(where);
      // Each timing, then a check: a GPU error stops the run before the next.
      const timed = async (
        spike: Spike,
        encode: (enc: GPUCommandEncoder, ts: Ts) => void,
      ): Promise<number> => {
        const ms = await spike.time(encode);
        stopOnError(where);
        return ms;
      };
      let views = 0;
      for (const samples of sampleCounts) {
        const spike = new Spike(device, name, timestamps, format, samples);
        spike.checkGpu = checkWhere;
        for (const density of densities) {
          const c = city(density);
          spike.setCity(c);
          for (const v of VIEWS) {
            where = `${samples}× samples, density ${density}, ${v.name}`;
            status.textContent = `${where}: measuring…`;
            if (inject === "gpu-error" && views === 1) {
              // A mappable buffer can't also be storage: a validation error the
              // device reports as uncaptured, not one thrown here.
              device.createBuffer({
                size: 16,
                usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.STORAGE,
              });
              await device.queue.onSubmittedWorkDone();
            }
            views++;
            const { tiles, capped } = spike.setView(v.eye, v.target, c);
            await wait(300);
            const receiverBase = await timed(spike, (e, ts) =>
              spike.terrain(e, "base", ts),
            );
            const binning = await timed(spike, (e, ts) => spike.bin(e, ts));
            const receiverMarks = await timed(spike, (e, ts) =>
              spike.terrain(e, "receiver", ts),
            );
            const baseDepthFirst = await timed(spike, (e, ts) =>
              spike.terrainDepthFirst(e, "baseEqual", ts),
            );
            const receiverDepthFirst = await timed(spike, (e, ts) =>
              spike.terrainDepthFirst(e, "receiverEqual", ts),
            );
            await timed(spike, (e) => spike.terrain(e, "base", undefined));
            const prepassPass = await timed(spike, (e, ts) =>
              spike.prepass(e, ts),
            );
            const deferredPass = await timed(spike, (e, ts) =>
              spike.deferred(e, ts),
            );
            const applyPass = await timed(spike, (e, ts) =>
              spike.terrain(e, "apply", ts),
            );
            const volumesPass = await timed(spike, (e, ts) =>
              spike.volumes(e, ts),
            );
            const sliceBuild =
              spike.sliceCount > 0
                ? await timed(spike, (e, ts) => spike.buildSlices(e, ts))
                : 0;
            const receiverSliced = await timed(spike, (e, ts) =>
              spike.terrain(e, "sliced", ts),
            );
            costs.push({
              samples,
              density,
              view: v.name,
              marks: c.count,
              tiles,
              tilesCapped: capped,
              slices: spike.sliceCount,
              sliceMiB: round(
                (spike.sliceCount * SLICE_TEXELS * SLICE_TEXELS * 4) / 2 ** 20,
                1,
              ),
              receiverBase: round(receiverBase),
              binning: round(binning),
              receiverMarks: round(receiverMarks),
              deferredPass: round(deferredPass),
              volumesPass: round(volumesPass),
              sliceBuild: round(sliceBuild),
              receiverSliced: round(receiverSliced),
              baseDepthFirst: round(baseDepthFirst),
              receiverDepthFirst: round(receiverDepthFirst),
              prepassPass: round(prepassPass),
              applyPass: round(applyPass),
              perTick: {
                receiver: round(binning + receiverMarks - receiverBase),
                receiverDepthFirst: round(
                  binning + receiverDepthFirst - baseDepthFirst,
                ),
                deferred: round(binning + deferredPass),
                projectionBuffer: round(
                  binning +
                    prepassPass +
                    deferredPass +
                    applyPass -
                    receiverBase,
                ),
                volumes: round(volumesPass),
                texture: round(receiverSliced - receiverBase),
                textureRebuild: round(sliceBuild),
              },
            });

            // Quality: one tick of each with its counters.
            const enc = device.createCommandEncoder();
            enc.clearBuffer(spike.statsBuf);
            spike.bin(enc, undefined, true);
            spike.terrainDepthFirst(enc, "receiverEqualCount", undefined);
            spike.terrain(enc, "base", undefined);
            spike.prepass(enc, undefined);
            spike.deferred(enc, undefined, true);
            spike.buildSlices(enc, undefined);
            spike.terrain(enc, "slicedCount", undefined);
            device.queue.submit([enc.finish()]);
            const s = await spike.readStats();
            stopOnError(where);
            const cityPixels = s[4]! + s[9]!;
            quality.push({
              samples,
              density,
              view: v.name,
              binEntries: s[1]!,
              binDropped: s[0]!,
              fullestBin: s[8]!,
              receiverCovered: s[2]!,
              deferredCovered: s[3]!,
              receiverInvocations: s[10]!,
              deferredGround: s[11]!,
              magnified: share(s[5]!, cityPixels),
              minified: share(s[6]!, cityPixels),
              widthOff: share(s[7]!, cityPixels),
              unsliced: share(s[9]!, cityPixels),
            });
            if (!shown && v.name === showView) {
              spike.show(showVariant, context);
              shown = true;
            }
            table(
              $<HTMLTableElement>("costs"),
              costs as unknown as Record<string, unknown>[],
            );
            table(
              $<HTMLTableElement>("quality"),
              quality as unknown as Record<string, unknown>[],
            );
          }
        }
      }
      // The last view shown, and anything after the last check: an error
      // there stops the run too, rather than returning a result with it.
      await device.queue.onSubmittedWorkDone();
      stopOnError("the final view");
      status.textContent = `Done on ${name}.`;
      return {
        // The spike's revision: 1 was the first run's; 2 adds the prepass,
        // depth-first receivers, near-plane clipping, fill prisms and the rebuild's time;
        // 3 fixes the depth-only pipeline and the unmultisampled color target;
        // 4 stops on a GPU error anywhere, and returns no result with one.
        revision: 4,
        adapter: name,
        timestamps,
        settings: {
          width: WIDTH,
          height: HEIGHT,
          samples: sampleCounts,
          fovYDegrees: 60,
          binPixels: TILE_PX,
          binCapacity: BIN_CAP,
          sliceTexels: SLICE_TEXELS,
          maxSlices: MAX_SLICES,
          iterations: ITERATIONS,
          densities,
        },
        costs,
        quality,
      };
    }

    return {
      run,
      dispose: () => device?.destroy(),
    };
  },
};
