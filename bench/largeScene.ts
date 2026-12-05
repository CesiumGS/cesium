// CS-1854: style evaluation and label collision on a large scene, in the
// Lab (`npx @cesium/dyno lab largeScene`, `dyno measure start lab
// largeScene`). "A large scene" is CS-1793's design target
// (docs/design/renderer-agnostic-output.md, section 7): 1,000,000 features
// over about 1,000 tiles, a feature-rate style that reads time, and 20,000
// label candidates. Here, 977 tiles of 1,024 features (1,000,448), so each
// tile's columns start on a 256-byte boundary. Every tick advances the
// clock by 1/60 s (and pans the labels by a few pixels), so each tick's
// work is new.
//
// What it measures per tick, each a path the styling pipeline's design
// (docs/design/styling-pipeline.md) weighs:
//
// - evaluation on the CPU, a tile at a time (a fused TypeScript stand-in,
//   hand-specialized to this one style, not the runtime's column evaluator,
//   which the runtime's WebAssembly module doesn't export yet:
//   bench/largeSceneCpu.ts);
// - evaluation by the runtime's generated WGSL kernel (CS-1643's writer,
//   from cesium-runtime/crates/style-tree/readback/largeScene.json): one
//   dispatch per tile, as a job per tile would, and in chunks of at most
//   MAX_ROWS_PER_DISPATCH features;
// - evaluation by a fixed interpreter: not built yet (item 5 of the styling
//   pipeline's build order, docs/design/styling-pipeline.md, section 12);
// - collision on the CPU: a stand-in for CS-1328's CPU form, not built yet;
// - collision by a GPU kernel: not built yet (CS-1327; build item 9 of the
//   same document, section 12).
//
// The generated-kernel arm is a comparison arm only: under
// docs/design/styling-pipeline.md, section 6.6, and CS-1857, the engine
// makes no shader from a style.
//
// Each answer is checked: the CPU stand-in and the GPU kernel against the
// runtime's column evaluator at its sample features and times, within the
// fixture's tolerance. GPU time is the pass's timestamps where the device
// has them, and otherwise the wall time from submit to the queue's done.
//
// GPU safety (AGENTS.md): the suite adds no kernel of its own. The
// generated kernel has no loop and clamps every index (naga checks it in
// cesium-runtime's shader crate). Work per dispatch is bounded here: a
// dispatch covers at most MAX_ROWS_PER_DISPATCH features of a loopless
// kernel.
//
// Synthetic data, generated from a seed; no download, no token. Test
// support: nothing under packages/ imports it.
import fixtureUrl from "../cesium-runtime/crates/style-tree/readback/largeScene.json?url";
import type { Harness } from "../lab/harness.ts";
import {
  CPU_TOLERANCE,
  type Agreement,
  type LargeSceneFixture,
  CollisionGrid,
  agreement,
  candidates,
  collide,
  cpuAgreement,
  evaluateScene,
  sceneColumns,
} from "./largeSceneCpu.ts";

/** The most features one dispatch evaluates (the chunked path's chunk). */
export const MAX_ROWS_PER_DISPATCH = 262_144;
/** The generated kernel's workgroup size (`readback_kernel`'s). */
const WORKGROUP = 64;
/** Label candidates in view. */
export const CANDIDATES = 20_000;
/** Seconds a tick advances the clock. */
const TICK_SECONDS = 1 / 60;

export interface Ticks {
  /** Ticks run before the timed ones, for each path. */
  warm: number;
  cpu: number;
  gpu: number;
  collision: number;
}

const TICKS: Ticks = { warm: 3, cpu: 15, gpu: 60, collision: 30 };

export interface LargeSceneRow {
  stage: "evaluation" | "collision";
  path:
    | "cpu-fused-standin"
    | "gpu-generated-per-tile"
    | "gpu-generated-chunked"
    | "gpu-interpreter"
    | "cpu-form"
    | "gpu-kernel";
  label: string;
  /** "measured", or why not. */
  status: "measured" | "not built yet";
  /** Features or candidates per tick. */
  count: number;
  /** Dispatches per tick (GPU paths). */
  dispatches: number | null;
  ticks: number;
  /** Per tick, in milliseconds. */
  median: number | null;
  p90: number | null;
  /** Wall time per tick, where `median` is the GPU's timestamps; else null. */
  wallMedian: number | null;
  wallP90: number | null;
  timer: "gpu-timestamps" | "wall" | null;
  /** Against the runtime's answers; null where nothing is compared. */
  agrees: boolean | null;
  worstRatio: number | null;
  note: string;
}

export interface LargeSceneResult {
  features: number;
  tiles: number;
  tileFeatures: number;
  candidates: number;
  timestampQuery: boolean;
  rows: LargeSceneRow[];
  /** Labels placed on the last collision tick. */
  placed: number | null;
  failures: string[];
}

export interface MeasureOptions {
  device: GPUDevice;
  fixture: LargeSceneFixture;
  /** Tiles to build (the fixture's by default; fewer for tests). */
  tiles?: number;
  candidates?: number;
  ticks?: Partial<Ticks>;
  now?: () => number;
  status?: (text: string) => void;
}

function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

function notBuilt(
  stage: LargeSceneRow["stage"],
  path: LargeSceneRow["path"],
  label: string,
  count: number,
  note: string,
): LargeSceneRow {
  return {
    stage,
    path,
    label,
    status: "not built yet",
    count,
    dispatches: null,
    ticks: 0,
    median: null,
    p90: null,
    wallMedian: null,
    wallP90: null,
    timer: null,
    agrees: null,
    worstRatio: null,
    note,
  };
}

/** The generated kernel on one device, over the scene's buffers. */
class GeneratedKernel {
  private readonly buffers: GPUBuffer[] = [];
  readonly uniform: GPUBuffer;
  readonly out: GPUBuffer;
  readonly perTile: GPUBindGroup[] = [];
  readonly chunks: { group: GPUBindGroup; rows: number }[] = [];
  pipeline!: GPUComputePipeline;
  private readonly querySet?: GPUQuerySet;
  private readonly resolve?: GPUBuffer;
  private readonly stamps?: GPUBuffer;
  private readonly tableBuffers: Map<string, GPUBuffer>;
  private readonly rows: number;

  constructor(
    private readonly device: GPUDevice,
    private readonly fixture: LargeSceneFixture,
    columns: {
      height: Float32Array<ArrayBuffer>;
      phase: Float32Array<ArrayBuffer>;
    },
    private readonly tiles: number,
  ) {
    const make = (
      size: number,
      usage: number,
      data?: ArrayBufferView<ArrayBuffer>,
    ) => {
      const b = device.createBuffer({
        size,
        usage: usage | GPUBufferUsage.COPY_DST,
      });
      if (data) {
        device.queue.writeBuffer(b, 0, data);
      }
      this.buffers.push(b);
      return b;
    };
    this.uniform = make(
      fixture.uniforms.length * 4,
      GPUBufferUsage.UNIFORM,
      new Float32Array(fixture.uniforms),
    );
    this.tableBuffers = new Map<string, GPUBuffer>([
      [
        "height",
        make(columns.height.byteLength, GPUBufferUsage.STORAGE, columns.height),
      ],
      [
        "phase",
        make(columns.phase.byteLength, GPUBufferUsage.STORAGE, columns.phase),
      ],
    ]);
    const rows = columns.height.length;
    this.out = make(
      rows * fixture.stride * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    );
    if (device.features.has("timestamp-query")) {
      this.querySet = device.createQuerySet({ type: "timestamp", count: 2 });
      this.resolve = make(
        16,
        GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      );
      this.stamps = make(16, GPUBufferUsage.MAP_READ);
    }
    this.rows = rows;
  }

  /** Compiles the kernel; its compiler's errors, if any. */
  async build(): Promise<string[]> {
    const { device, fixture } = this;
    const module = device.createShaderModule({ code: fixture.wgsl.code });
    const info = await module.getCompilationInfo();
    const errors = info.messages
      .filter((m) => m.type === "error")
      .map((m) => `${m.lineNum}:${m.linePos} ${m.message}`);
    if (errors.length > 0) {
      return errors;
    }
    device.pushErrorScope("validation");
    this.pipeline = device.createComputePipeline({
      layout: "auto",
      compute: { module, entryPoint: fixture.wgsl.entry },
    });
    const layout = this.pipeline.getBindGroupLayout(0);
    const group = (first: number, count: number) =>
      device.createBindGroup({
        layout,
        entries: [
          {
            binding: fixture.wgsl.uniformBinding,
            resource: { buffer: this.uniform },
          },
          ...fixture.wgsl.tables.map((t) => ({
            binding: t.binding,
            resource: {
              buffer: this.tableBuffers.get(t.column)!,
              offset: first * 4,
              size: count * 4,
            },
          })),
          {
            binding: fixture.wgsl.outBinding,
            resource: {
              buffer: this.out,
              offset: first * fixture.stride * 4,
              size: count * fixture.stride * 4,
            },
          },
        ],
      });
    for (let t = 0; t < this.tiles; t++) {
      this.perTile.push(group(t * fixture.tileFeatures, fixture.tileFeatures));
    }
    for (let first = 0; first < this.rows; first += MAX_ROWS_PER_DISPATCH) {
      const rows = Math.min(MAX_ROWS_PER_DISPATCH, this.rows - first);
      this.chunks.push({ group: group(first, rows), rows });
    }
    const error = await device.popErrorScope();
    return error ? [error.message] : [];
  }

  setTime(seconds: number): void {
    this.device.queue.writeBuffer(
      this.uniform,
      this.fixture.timeLane * 4,
      Float32Array.of(seconds),
    );
  }

  /** The dispatches one tick makes on a path. */
  dispatches(
    path: "per-tile" | "chunked",
  ): { group: GPUBindGroup; rows: number }[] {
    return path === "per-tile"
      ? this.perTile.map((group) => ({
          group,
          rows: this.fixture.tileFeatures,
        }))
      : this.chunks;
  }

  encode(encoder: GPUCommandEncoder, path: "per-tile" | "chunked"): void {
    const pass = encoder.beginComputePass(
      this.querySet
        ? {
            timestampWrites: {
              querySet: this.querySet,
              beginningOfPassWriteIndex: 0,
              endOfPassWriteIndex: 1,
            },
          }
        : {},
    );
    pass.setPipeline(this.pipeline);
    for (const { group, rows } of this.dispatches(path)) {
      if (rows > MAX_ROWS_PER_DISPATCH) {
        throw new Error(`a dispatch of ${rows} features is past the bound`);
      }
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(rows / WORKGROUP));
    }
    pass.end();
    if (this.querySet && this.resolve && this.stamps) {
      encoder.resolveQuerySet(this.querySet, 0, 2, this.resolve, 0);
      encoder.copyBufferToBuffer(this.resolve, 0, this.stamps, 0, 16);
    }
  }

  /** One tick; its GPU milliseconds (timestamps), or null without them. */
  async tick(path: "per-tile" | "chunked"): Promise<number | null> {
    const encoder = this.device.createCommandEncoder();
    this.encode(encoder, path);
    this.device.queue.submit([encoder.finish()]);
    if (!this.stamps) {
      await this.device.queue.onSubmittedWorkDone();
      return null;
    }
    await this.stamps.mapAsync(GPUMapMode.READ);
    const t = new BigInt64Array(this.stamps.getMappedRange().slice(0));
    this.stamps.unmap();
    return Number(t[1]! - t[0]!) / 1e6;
  }

  /** The sample features' rows after a tick on `path` at `seconds`. */
  async samples(
    path: "per-tile" | "chunked",
    seconds: number,
    samples: readonly number[],
  ): Promise<(Float32Array | undefined)[]> {
    const { stride } = this.fixture;
    const inScene = samples.filter((i) => i < this.rows);
    const bytes = Math.max(inScene.length * stride * 4, 16);
    const read = this.device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.setTime(seconds);
    const encoder = this.device.createCommandEncoder();
    this.encode(encoder, path);
    inScene.forEach((i, k) =>
      encoder.copyBufferToBuffer(
        this.out,
        i * stride * 4,
        read,
        k * stride * 4,
        stride * 4,
      ),
    );
    this.device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const all = new Float32Array(read.getMappedRange().slice(0));
    read.unmap();
    read.destroy();
    let k = 0;
    return samples.map((i) =>
      i < this.rows ? all.subarray(k * stride, ++k * stride) : undefined,
    );
  }

  dispose(): void {
    for (const b of this.buffers) {
      b.destroy();
    }
    this.querySet?.destroy();
  }
}

function worse(a: Agreement, b: Agreement): Agreement {
  return {
    compared: a.compared + b.compared,
    worstRatio: Math.max(a.worstRatio, b.worstRatio),
    worst: b.worstRatio > a.worstRatio ? b.worst : a.worst,
  };
}

/** Every path, on `device`. */
export async function measureLargeScene(
  options: MeasureOptions,
): Promise<LargeSceneResult> {
  const { device, fixture } = options;
  const now = options.now ?? (() => performance.now());
  const status = options.status ?? (() => {});
  const ticks = { ...TICKS, ...options.ticks };
  const tiles = Math.min(options.tiles ?? fixture.tiles, fixture.tiles);
  const count = tiles * fixture.tileFeatures;
  const candidateCount = options.candidates ?? CANDIDATES;
  const failures: string[] = [];
  const rows: LargeSceneRow[] = [];
  let lost: string | undefined;
  void device.lost.then((info) => {
    lost = `${info.reason}: ${info.message}`;
  });
  const stillThere = () => {
    if (lost) {
      throw new Error(`The WebGPU device was lost: ${lost}`);
    }
  };

  status(`Generating ${count.toLocaleString("en-US")} features…`);
  const columns = sceneColumns(count, fixture.seed);

  // -- Evaluation on the CPU.
  status("Evaluation on the CPU…");
  const cpuOut = new Float32Array(count * fixture.stride);
  const cpuTimes: number[] = [];
  for (let t = 0; t < ticks.warm + ticks.cpu; t++) {
    const t0 = now();
    evaluateScene(
      columns,
      fixture.tileFeatures,
      t * TICK_SECONDS,
      cpuOut,
      fixture.stride,
    );
    if (t >= ticks.warm) {
      cpuTimes.push(now() - t0);
    }
  }
  // The row evaluator on a small table, and the timed evaluateScene's own
  // output at the samples, after one pass at each fixture time.
  let cpuCheck = cpuAgreement(fixture);
  for (const answers of fixture.answers) {
    evaluateScene(
      columns,
      fixture.tileFeatures,
      answers.time,
      cpuOut,
      fixture.stride,
    );
    cpuCheck = worse(
      cpuCheck,
      agreement(
        fixture,
        answers,
        (k, lane) => {
          const i = fixture.samples[k]!;
          return i < count ? cpuOut[i * fixture.stride + lane] : undefined;
        },
        CPU_TOLERANCE,
      ),
    );
  }
  rows.push({
    stage: "evaluation",
    path: "cpu-fused-standin",
    label: "CPU, a fused TypeScript stand-in, a tile at a time",
    status: "measured",
    count,
    dispatches: null,
    ticks: cpuTimes.length,
    median: quantile(cpuTimes, 0.5),
    p90: quantile(cpuTimes, 0.9),
    wallMedian: null,
    wallP90: null,
    timer: "wall",
    agrees: cpuCheck.compared > 0 && cpuCheck.worstRatio <= 1,
    worstRatio: cpuCheck.worstRatio,
    note: "Hand-specialized to this one style (one fused row-by-row loop, constants folded in, V8's math), on the page's main thread. It is not the runtime's evaluator (node by node over columns), which the runtime's WebAssembly module doesn't export yet. Its cost relative to the runtime's CPU path: can't tell, until a follow-up exports that evaluator and measures it. Agrees within 1e-6 absolute.",
  });

  // -- Evaluation by the generated kernel.
  const kernel = new GeneratedKernel(device, fixture, columns, tiles);
  try {
    status("The generated kernel: compiling…");
    const errors = await kernel.build();
    if (errors.length > 0) {
      failures.push(`the generated kernel: ${errors[0]}`);
    }
    for (const path of ["per-tile", "chunked"] as const) {
      if (errors.length > 0) {
        break;
      }
      stillThere();
      status(`The generated kernel, ${path}…`);
      let check: Agreement = { compared: 0, worstRatio: 0, worst: null };
      for (const answers of fixture.answers) {
        const got = await kernel.samples(path, answers.time, fixture.samples);
        check = worse(
          check,
          agreement(fixture, answers, (k, lane) => got[k]?.[lane]),
        );
      }
      const gpuTimes: number[] = [];
      const wallTimes: number[] = [];
      let timer: LargeSceneRow["timer"] = "wall";
      device.pushErrorScope("validation");
      for (let t = 0; t < ticks.warm + ticks.gpu; t++) {
        stillThere();
        kernel.setTime(t * TICK_SECONDS);
        const t0 = now();
        const gpuMs = await kernel.tick(path);
        const wall = now() - t0;
        if (gpuMs !== null) {
          timer = "gpu-timestamps";
        }
        if (t >= ticks.warm) {
          gpuTimes.push(gpuMs ?? wall);
          wallTimes.push(wall);
        }
      }
      const loopError = await device.popErrorScope();
      if (loopError) {
        failures.push(`the generated kernel, ${path}: ${loopError.message}`);
      }
      const dispatches = kernel.dispatches(path).length;
      rows.push({
        stage: "evaluation",
        path:
          path === "per-tile"
            ? "gpu-generated-per-tile"
            : "gpu-generated-chunked",
        label:
          path === "per-tile"
            ? "GPU, the generated kernel, a dispatch per tile"
            : `GPU, the generated kernel, chunks of up to ${MAX_ROWS_PER_DISPATCH.toLocaleString("en-US")}`,
        status: "measured",
        count,
        dispatches,
        ticks: gpuTimes.length,
        median: quantile(gpuTimes, 0.5),
        p90: quantile(gpuTimes, 0.9),
        wallMedian: timer === "wall" ? null : quantile(wallTimes, 0.5),
        wallP90: timer === "wall" ? null : quantile(wallTimes, 0.9),
        timer,
        agrees: check.compared > 0 && check.worstRatio <= 1,
        worstRatio: check.compared > 0 ? check.worstRatio : null,
        note: "A comparison arm only: under docs/design/styling-pipeline.md, section 6.6, and CS-1857, no shader is made from a style in the engine. CS-1643's WGSL writer's kernel, from the runtime's fixture; one compute pass a tick.",
      });
    }
  } finally {
    kernel.dispose();
  }
  rows.push(
    notBuilt(
      "evaluation",
      "gpu-interpreter",
      "GPU, a fixed interpreter",
      count,
      "Not built yet (item 5 of the build order in docs/design/styling-pipeline.md, section 12): this slot measures the fixed interpreter once it exists.",
    ),
  );

  // -- Collision.
  status(`Collision: ${candidateCount.toLocaleString("en-US")} candidates…`);
  const labels = candidates(candidateCount, fixture.seed);
  const grid = new CollisionGrid(candidateCount);
  const shown = new Uint8Array(candidateCount);
  const collisionTimes: number[] = [];
  let placed: number | null = null;
  for (let t = 0; t < ticks.warm + ticks.collision; t++) {
    const t0 = now();
    placed = collide(labels, t, grid, shown);
    if (t >= ticks.warm) {
      collisionTimes.push(now() - t0);
    }
  }
  rows.push({
    stage: "collision",
    path: "cpu-form",
    label: "CPU, greedy placement over a grid index",
    status: "measured",
    count: candidateCount,
    dispatches: null,
    ticks: collisionTimes.length,
    median: quantile(collisionTimes, 0.5),
    p90: quantile(collisionTimes, 0.9),
    wallMedian: null,
    wallP90: null,
    timer: "wall",
    agrees: null,
    worstRatio: null,
    note: "A stand-in for CS-1328's CPU form, which isn't built: placement in priority order with padding, no fading, no depth test. Limits: anchors are already in screen pixels, so there is no per-tick projection; one axis-aligned box per label (no line labels, rotation or glyph boxes); a 3 px pan a tick stands in for camera motion; boxes partly off screen are culled; the priority sort is outside the timed tick; it runs on the page's main thread.",
  });
  rows.push(
    notBuilt(
      "collision",
      "gpu-kernel",
      "GPU, a collision kernel",
      candidateCount,
      "Not built yet (CS-1327; build item 9 of docs/design/styling-pipeline.md, section 12): no GPU collision kernel exists; this slot measures it once one does.",
    ),
  );

  for (const r of rows) {
    if (r.agrees === false) {
      failures.push(
        `${r.label}: differs from the runtime's answers (${r.worstRatio} of the tolerance)`,
      );
    }
  }
  return {
    features: count,
    tiles,
    tileFeatures: fixture.tileFeatures,
    candidates: candidateCount,
    timestampQuery: device.features.has("timestamp-query"),
    rows,
    placed,
    failures,
  };
}

async function runLargeScene(
  status: (text: string) => void,
  params: URLSearchParams,
): Promise<LargeSceneResult> {
  status("Reading the fixture…");
  const fixture = (await (await fetch(fixtureUrl)).json()) as LargeSceneFixture;
  const tilesParam = params.get("tiles");
  const tiles = tilesParam === null ? undefined : Number(tilesParam);
  if (
    tiles !== undefined &&
    !(Number.isInteger(tiles) && tiles >= 1 && tiles <= fixture.tiles)
  ) {
    throw new Error(
      `?tiles= takes an integer from 1 to ${fixture.tiles}; got "${tilesParam}".`,
    );
  }
  const adapter = await navigator.gpu?.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) {
    throw new Error("No WebGPU adapter in this browser.");
  }
  const timestamps = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({
    requiredFeatures: timestamps ? ["timestamp-query"] : [],
  });
  try {
    return await measureLargeScene({
      device,
      fixture,
      status,
      ...(tiles === undefined ? {} : { tiles }),
    });
  } finally {
    device.destroy();
  }
}

const ms = (x: number | null): string =>
  x === null ? "—" : `${x.toPrecision(3)} ms`;

function render(table: HTMLTableElement, result: LargeSceneResult): void {
  table.replaceChildren();
  const head = table.createTHead().insertRow();
  for (const label of [
    "Stage",
    "Path",
    "Count",
    "Per tick, median",
    "p90",
    "Answers",
    "Note",
  ]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    head.append(th);
  }
  const body = table.createTBody();
  for (const r of result.rows) {
    const tr = body.insertRow();
    const cells = [
      r.stage,
      r.label,
      `${r.count.toLocaleString("en-US")}${r.dispatches === null ? "" : `, ${r.dispatches.toLocaleString("en-US")} dispatches`}`,
      r.status === "measured"
        ? `${ms(r.median)}${r.timer === "wall" ? " (wall)" : r.wallMedian === null ? "" : `, wall ${ms(r.wallMedian)}`}`
        : r.status,
      ms(r.p90),
      r.agrees === null
        ? "—"
        : r.agrees
          ? "agree"
          : `differ (${r.worstRatio?.toPrecision(3)}× the tolerance)`,
      r.note,
    ];
    for (const text of cells) {
      tr.insertCell().textContent = text;
    }
  }
}

export const harness: Harness = {
  mount(root, params) {
    const title = document.createElement("h1");
    title.textContent = "Style evaluation and label collision on a large scene";
    const note = document.createElement("p");
    note.textContent =
      "A feature-rate style that reads time, evaluated each tick over about a million synthetic features in about a thousand tiles, by a fused CPU stand-in and by the runtime's generated WGSL kernel (a comparison arm only: the engine makes no shader from a style); and label collision over 20,000 candidates. Every answer is checked against the runtime's column evaluator at its sample features (CS-1854).";
    const statusLine = document.createElement("p");
    statusLine.className = "status";
    statusLine.setAttribute("role", "status");
    const table = document.createElement("table");
    root.append(title, note, statusLine, table);
    const status = (text: string): void => {
      statusLine.textContent = text;
    };
    return {
      run: async () => {
        const result = await runLargeScene(status, params);
        render(table, result);
        status(
          result.failures.length === 0
            ? "Done: every measured path agrees with the runtime."
            : `Done, with problems: ${result.failures.join("; ")}`,
        );
        return result;
      },
    };
  },
};
