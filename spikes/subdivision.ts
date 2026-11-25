// CS-577: subdivision surfaces through OpenSubdiv in WebAssembly, or through
// a TypeScript patch conversion, measured on the same cages (the owner's
// CS-300: "spike it first, to understand performance tradeoffs").
//
// Both routes turn a Catmull-Clark cage into bicubic Bézier patches by
// feature-adaptive refinement to an isolation level, and the GPU's patch path
// (packages/core/src/brep/gpuPatches.ts) draws them. Per model and route:
//   - conversion time on the main thread (the first run, then the median of
//     the next RUNS), with OpenSubdiv's stages;
//   - patches (regular and end caps), and memory: typed-array bytes alive at
//     once for TypeScript, malloc's footprint for OpenSubdiv;
//   - accuracy against a reference limit surface: OpenSubdiv's Gregory end
//     caps at level REFERENCE_LEVEL, evaluated at the same (face, u, v), and
//     at the cage's vertices against the exact limit positions; the
//     reference's own spread is its distance to the same build two levels
//     shallower;
//   - the GPU's draw cost of each route's patches, the same view;
//   - download size of OpenSubdiv's WebAssembly (speed and size builds).
// The TypeScript module's size is measured by subdivision/size.mjs (it needs a
// bundler, which a page doesn't have).
//
// OpenSubdiv's build (subdivision/osd/build.sh) lives outside the repository;
// the dev server serves it at /opensubdiv-wasm/ when OPENSUBDIV_WASM_DIR is
// set. Without it, the page measures the TypeScript route alone and says so.
import "../lab/harness.css";
import type { Harness } from "../lab/harness.ts";
import { CapacityError } from "../packages/core/src/scene/CapacityError.ts";
import {
  Engine,
  OffscreenTarget,
  UNITLESS_EXPOSURE,
  type View,
} from "../packages/core/src/index.ts";
import { catmarkToBezier, type BezierPatches } from "./subdivision/catmark.ts";
import { models, type ControlMesh } from "./subdivision/models.ts";
import {
  convert,
  loadOpenSubdiv,
  type OpenSubdiv,
} from "./subdivision/opensubdiv.ts";
import {
  compare,
  diagonal,
  evaluatePatches,
  makeSamples,
  patchIndex,
  toBrepForm,
  type Agreement,
} from "./subdivision/patches.ts";

/** Isolation levels measured for time, memory and the GPU. */
const LEVELS = [2, 4] as const;
/** Isolation levels for the accuracy curve (small models). */
const ACCURACY_LEVELS = [1, 2, 3, 4, 5, 6] as const;
/** Timed runs after the first. */
const RUNS = 5;
/** OpenSubdiv's Gregory end caps at this level are the reference limit surface. */
const REFERENCE_LEVEL = 10;
/** Models with more faces than this are timed and drawn, but not compared with the reference (its level-10 build would be large). */
const ACCURACY_MAX_FACES = 1000;
/** The GPU's pixel error target, as in the b-rep examples. */
const ERROR_PIXELS = 0.5;
const WIDTH = 1024;
const HEIGHT = 768;
/** Render space: the model's draw origin, 6,378 km out, as the b-rep spikes do. */
const ORIGIN = Float64Array.of(6_378_137, 0, 0);

const TEMPLATE = `
<h1>Subdivision surfaces: OpenSubdiv in WebAssembly, or TypeScript?</h1>
<p>
  The decision (CS-300, then this spike, CS-577): convert Catmull-Clark cages to the
  GPU's Bézier patches with OpenSubdiv's Far compiled to WebAssembly, or with a
  conversion written in TypeScript. Both routes refine feature-adaptively to the same
  isolation level and give the same patches on regular faces; they differ in the end
  caps at extraordinary vertices, in what they cover (OpenSubdiv: creases, holes,
  triangles and n-gons, face-varying data; the TypeScript route: smooth quads with
  boundaries), in time, memory and download size.
</p>
<div class="status">Run to measure on this machine.</div>
<div data-id="setup"></div>
<h2>Conversion on the CPU</h2>
<p data-id="conversion-note"></p>
<table data-id="conversion"></table>
<h2>Accuracy against the limit surface</h2>
<p data-id="accuracy-note"></p>
<table data-id="accuracy"></table>
<h2>Drawing on the GPU</h2>
<p data-id="gpu-note"></p>
<table data-id="gpu"></table>
<h2>Download size</h2>
<table data-id="size"></table>`;

interface ConversionRow {
  model: string;
  faces: number;
  route: "TypeScript" | "OpenSubdiv";
  level: number;
  patches: number;
  caps: number | null;
  firstMs: number;
  medianMs: number;
  stagesMs?: Record<string, number>;
  /** TypeScript: typed-array bytes alive at once. OpenSubdiv: malloc's footprint growth. */
  peakBytes: number;
  /** Bytes the result holds (TypeScript: its arrays; OpenSubdiv: malloc in use with the conversion alive). */
  heldBytes: number;
}

interface AccuracyRow {
  model: string;
  route: "TypeScript" | "OpenSubdiv";
  level: number;
  /** Against the reference, m. */
  maxDistance: number;
  rmsDistance: number;
  /** maxDistance over the cage's bounding-box diagonal. */
  relative: number;
  /** Degrees. */
  maxAngle: number;
  /** At the cage's vertices, against the exact limit positions, m. */
  cornerDistance: number;
}

interface ReferenceRow {
  model: string;
  diagonal: number;
  /** The reference against its own build two levels shallower, m: how settled it is. */
  spread: number;
  /** The reference at the cage's vertices against the exact limit positions, m. */
  cornerDistance: number;
}

interface GpuRow {
  model: string;
  route: "TypeScript" | "OpenSubdiv";
  level: number;
  patches: number;
  cells: number;
  addMs: number;
  cpuFrameMs: number;
  gpuMs: number | null;
  passes: Record<string, number>;
  /** Why it wasn't drawn, when it wasn't (a world's arena too small for its patch data). */
  notDrawn?: string;
}

interface SizeRow {
  build: string;
  wasmBytes: number;
  wasmGzip: number;
  loaderBytes: number;
  loaderGzip: number;
}

export interface SubdivisionResult {
  adapter: string;
  openSubdiv: boolean;
  settings: Record<string, number | string>;
  conversion: ConversionRow[];
  accuracy: AccuracyRow[];
  reference: ReferenceRow[];
  gpu: GpuRow[];
  size: SizeRow[];
  problems: string[];
  pass: boolean;
}

let root: HTMLElement;
const $ = (id: string) => root.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
let active: Engine | undefined;

function stop(engine: Engine | undefined): void {
  if (engine && active === engine) {
    active = undefined;
    engine.destroy();
  }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function gzipBytes(bytes: ArrayBuffer): Promise<number> {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

async function tryLoad(base: string): Promise<OpenSubdiv | undefined> {
  const probe = await fetch(`${base}opensubdiv.wasm`, { method: "HEAD" }).catch(
    () => undefined,
  );
  if (!probe?.ok) {
    return undefined;
  }
  return loadOpenSubdiv(base);
}

/** Times both routes on one model at one level. */
async function timeRoutes(
  mesh: ControlMesh,
  level: number,
  osd: OpenSubdiv | undefined,
): Promise<{ rows: ConversionRow[]; ts: BezierPatches; osd?: BezierPatches }> {
  const faces = mesh.indices.length / 4;
  const rows: ConversionRow[] = [];
  const times: number[] = [];
  let result = catmarkToBezier(mesh, level);
  for (let k = 0; k <= RUNS; k++) {
    const start = performance.now();
    result = catmarkToBezier(mesh, level);
    times.push(performance.now() - start);
  }
  rows.push({
    model: mesh.name,
    faces,
    route: "TypeScript",
    level,
    patches: result.patches.count,
    caps: result.stats.capPatches,
    firstMs: times[0]!,
    medianMs: median(times.slice(1)),
    peakBytes: result.stats.peakBytes,
    heldBytes: result.stats.outputBytes,
  });
  if (!osd) {
    return { rows, ts: result.patches };
  }
  const osdTimes: number[] = [];
  let last: ReturnType<typeof convert> | undefined;
  let stages: Record<string, number>[] = [];
  for (let k = 0; k <= RUNS; k++) {
    // A fresh instance per run, so its memory figures are its own.
    const m = await osd.instance();
    const start = performance.now();
    const c = convert(m, mesh, level, 0);
    osdTimes.push(performance.now() - start);
    stages.push({ ...c.times });
    last?.free();
    last = c;
  }
  stages = stages.slice(1);
  const stageMedians: Record<string, number> = {};
  for (const key of Object.keys(stages[0]!)) {
    stageMedians[key] = median(stages.map((s) => s[key]!));
  }
  rows.push({
    model: mesh.name,
    faces,
    route: "OpenSubdiv",
    level,
    patches: last!.patches.count,
    caps: null,
    firstMs: osdTimes[0]!,
    medianMs: median(osdTimes.slice(1)),
    stagesMs: stageMedians,
    peakBytes: last!.peakBytes,
    heldBytes: last!.heapBytes,
  });
  const patches = last!.patches;
  last!.free();
  return { rows, ts: result.patches, osd: patches };
}

/** Accuracy of both routes at each level against OpenSubdiv's Gregory build at REFERENCE_LEVEL. */
async function measureAccuracy(
  mesh: ControlMesh,
  osd: OpenSubdiv,
): Promise<{ rows: AccuracyRow[]; reference: ReferenceRow }> {
  const faces = mesh.indices.length / 4;
  const samples = makeSamples(faces);
  const m = await osd.instance();
  const ref = convert(m, mesh, REFERENCE_LEVEL, 1);
  const reference = ref.evaluate(samples);
  ref.free();
  const shallow = convert(m, mesh, REFERENCE_LEVEL - 2, 1);
  const shallowValues = shallow.evaluate(samples);
  shallow.free();
  const size = diagonal(mesh);
  const self = compare(reference, reference, samples, mesh);
  const spread = compare(shallowValues, reference, samples);
  const rows: AccuracyRow[] = [];
  const row = (
    route: AccuracyRow["route"],
    level: number,
    a: Agreement,
  ): AccuracyRow => ({
    model: mesh.name,
    route,
    level,
    maxDistance: a.maxDistance,
    rmsDistance: a.rmsDistance,
    relative: a.maxDistance / size,
    maxAngle: (a.maxAngle * 180) / Math.PI,
    cornerDistance: a.maxCornerDistance,
  });
  const out = new Float64Array(samples.faces.length * 9);
  for (const level of ACCURACY_LEVELS) {
    const ts = catmarkToBezier(mesh, level).patches;
    if (evaluatePatches(ts, patchIndex(ts, faces), samples, out) !== 0) {
      throw new Error(`${mesh.name}: the TypeScript patches miss samples`);
    }
    rows.push(row("TypeScript", level, compare(out, reference, samples, mesh)));
    const instance = await osd.instance();
    const c = convert(instance, mesh, level, 0);
    if (
      evaluatePatches(c.patches, patchIndex(c.patches, faces), samples, out) !==
      0
    ) {
      throw new Error(`${mesh.name}: OpenSubdiv's patches miss samples`);
    }
    c.free();
    rows.push(row("OpenSubdiv", level, compare(out, reference, samples, mesh)));
  }
  return {
    rows,
    reference: {
      model: mesh.name,
      diagonal: size,
      spread: spread.maxDistance,
      cornerDistance: self.maxCornerDistance,
    },
  };
}

/** The camera on a diagonal, `distance` m from the model's center, looking at it. */
function placeCamera(view: View, mesh: ControlMesh, distance: number): void {
  const p = mesh.positions;
  const center = [0, 0, 0];
  for (let i = 0; i < p.length; i++) {
    center[i % 3]! += (3 * p[i]!) / p.length;
  }
  const dir = [0.55, 0.45, 0.7];
  const l = Math.hypot(...dir);
  view.camera.position.set([
    ORIGIN[0]! + center[0]! + (dir[0]! / l) * distance,
    ORIGIN[1]! + center[1]! + (dir[1]! / l) * distance,
    ORIGIN[2]! + center[2]! + (dir[2]! / l) * distance,
  ]);
  view.camera.direction.set([-dir[0]! / l, -dir[1]! / l, -dir[2]! / l]);
  view.camera.orient(Float64Array.of(0, 0, 1));
  view.camera.version++;
}

/** Draws one route's patches and reads the GPU's and CPU's time. */
async function drawPatches(
  engine: Engine,
  mesh: ControlMesh,
  patches: BezierPatches,
  route: GpuRow["route"],
  level: number,
  lost: () => void,
): Promise<GpuRow> {
  const form = toBrepForm(patches);
  const world = engine.createWorld({
    maxDraws: 8,
    // Chunk vertices are about 262 bytes a chunk (2^18 chunks: 69 MB), and
    // span records and control points about 1.8 KB a patch; 128 MiB is
    // what a storage binding can hold on most devices.
    vertexBytes: 1 << 27,
    indexBytes: 1 << 24,
  });
  const view = engine.addView({
    target: new OffscreenTarget(WIDTH, HEIGHT),
    world,
    background: "color",
    clearColor: [0, 0, 0],
    observer: { exposure: UNITLESS_EXPOSURE },
  });
  const row: GpuRow = {
    model: mesh.name,
    route,
    level,
    patches: patches.count,
    cells: 0,
    addMs: 0,
    cpuFrameMs: 0,
    gpuMs: null,
    passes: {},
  };
  let brep: ReturnType<typeof world.addBrep> | undefined;
  try {
    placeCamera(view, mesh, 1.6 * diagonal(mesh));
    const addStart = performance.now();
    try {
      brep = world.addBrep(form, {
        origin: ORIGIN,
        errorPixels: ERROR_PIXELS,
        maxChunks: 1 << 18,
      });
    } catch (error) {
      if (error instanceof CapacityError) {
        row.notDrawn = error.message;
        return row;
      }
      throw error;
    }
    row.addMs = performance.now() - addStart;
    for (let k = 0; k < 90; k++) {
      engine.renderFrame();
      await sleep(0);
      lost();
    }
    for (let k = 0; k < 8; k++) {
      await sleep(100);
      engine.renderFrame();
    }
    const [stats] = await world.readPatchStats();
    const gpuMs = engine.stats.gpuMs;
    for (const name of ["cull", "dice", "opaque"]) {
      const value = engine.gpuPasses[name];
      if (value !== undefined) {
        row.passes[name] = value;
      }
    }
    row.cells = stats?.cells ?? 0;
    row.cpuFrameMs = engine.stats.cpuMs;
    row.gpuMs = Number.isNaN(gpuMs) ? null : gpuMs;
  } finally {
    engine.removeView(view);
    if (brep) {
      world.removeBrep(brep);
    }
    world.destroy();
  }
  return row;
}

async function runSubdivision(): Promise<SubdivisionResult> {
  const status = root.querySelector(".status")!;
  for (const id of ["conversion", "accuracy", "gpu", "size"]) {
    $(id).replaceChildren();
  }
  const problems: string[] = [];
  status.textContent = "loading OpenSubdiv…";
  const osd = await tryLoad("/opensubdiv-wasm/o3/");
  const osdSize = osd ? await tryLoad("/opensubdiv-wasm/oz/") : undefined;
  if (!osd) {
    problems.push(
      "OpenSubdiv's WebAssembly isn't served (set OPENSUBDIV_WASM_DIR): the TypeScript route only",
    );
  }
  const meshes = models();
  const settings: SubdivisionResult["settings"] = {
    "isolation levels (time, memory, GPU)": LEVELS.join(", "),
    "isolation levels (accuracy)": ACCURACY_LEVELS.join(", "),
    "timed runs after the first": RUNS,
    reference: `OpenSubdiv, Gregory end caps, level ${REFERENCE_LEVEL}`,
    "boundary rule": "edges and corners sharp (USD's edgeAndCorner)",
    "GPU error target, px": ERROR_PIXELS,
    "GPU target, px": `${WIDTH} × ${HEIGHT}`,
    "OpenSubdiv build": osd
      ? "3.8.0, Far, -O3 (speed); -Oz for size"
      : "not served",
  };
  renderSetup(settings, meshes);

  // Conversion.
  const conversion: ConversionRow[] = [];
  const drawable: {
    mesh: ControlMesh;
    level: number;
    ts: BezierPatches;
    osd?: BezierPatches;
  }[] = [];
  for (const mesh of meshes) {
    for (const level of LEVELS) {
      status.textContent = `converting ${mesh.name} at level ${level}…`;
      await sleep(0);
      const timed = await timeRoutes(mesh, level, osd);
      conversion.push(...timed.rows);
      drawable.push({ mesh, level, ts: timed.ts, osd: timed.osd });
      const [ts, theirs] = timed.rows;
      if (theirs && ts!.patches !== theirs.patches) {
        problems.push(
          `${mesh.name} at level ${level}: ${ts!.patches} TypeScript patches, ${theirs.patches} OpenSubdiv`,
        );
      }
    }
    renderConversion(conversion);
  }

  // Accuracy.
  const accuracy: AccuracyRow[] = [];
  const reference: ReferenceRow[] = [];
  if (osd) {
    for (const mesh of meshes) {
      if (mesh.indices.length / 4 > ACCURACY_MAX_FACES) {
        continue;
      }
      status.textContent = `accuracy: ${mesh.name}…`;
      await sleep(0);
      const measured = await measureAccuracy(mesh, osd);
      accuracy.push(...measured.rows);
      reference.push(measured.reference);
      renderAccuracy(accuracy, reference);
    }
  }

  // The GPU.
  const gpu: GpuRow[] = [];
  const engine = await Engine.create();
  active = engine;
  let lostReason: string | undefined;
  void engine.gpu.device.lost.then((info) => {
    lostReason = info.message || info.reason;
  });
  const gpuErrors: string[] = [];
  const onError = (event: Event) => {
    gpuErrors.push((event as GPUUncapturedErrorEvent).error.message);
  };
  engine.gpu.device.addEventListener("uncapturederror", onError);
  const lost = () => {
    if (lostReason !== undefined) {
      throw new Error(`the GPU device was lost (${lostReason}); stopped`);
    }
    if (active !== engine) {
      throw new Error("stopped");
    }
  };
  const adapter = describe(engine);
  try {
    // One model and route at a time: each draw makes its own world and view, and removes them.
    for (const item of drawable) {
      status.textContent = `drawing ${item.mesh.name} at level ${item.level}…`;
      gpu.push(
        await drawPatches(
          engine,
          item.mesh,
          item.ts,
          "TypeScript",
          item.level,
          lost,
        ),
      );
      if (item.osd) {
        gpu.push(
          await drawPatches(
            engine,
            item.mesh,
            item.osd,
            "OpenSubdiv",
            item.level,
            lost,
          ),
        );
      }
      renderGpu(gpu);
    }
  } finally {
    engine.gpu.device.removeEventListener("uncapturederror", onError);
    stop(engine);
  }
  if (gpuErrors.length) {
    problems.push(`GPU errors: ${gpuErrors.slice(0, 3).join(" | ")}`);
  }
  for (const row of gpu) {
    if (row.cells === 0 && !row.notDrawn) {
      problems.push(
        `${row.model} (${row.route}, level ${row.level}): nothing diced`,
      );
    }
  }

  // Size.
  const size: SizeRow[] = [];
  for (const [build, base] of [
    ["-O3 (speed, measured above)", "/opensubdiv-wasm/o3/"],
    ["-Oz (size)", "/opensubdiv-wasm/oz/"],
  ] as const) {
    if (!osd || (build.startsWith("-Oz") && !osdSize)) {
      continue;
    }
    const [wasm, loader] = await Promise.all(
      ["opensubdiv.wasm", "opensubdiv.mjs"].map(async (f) =>
        (await fetch(base + f)).arrayBuffer(),
      ),
    );
    size.push({
      build,
      wasmBytes: wasm!.byteLength,
      wasmGzip: await gzipBytes(wasm!),
      loaderBytes: loader!.byteLength,
      loaderGzip: await gzipBytes(loader!),
    });
  }
  renderSize(size);

  const pass = problems.length === 0 && osd !== undefined;
  status.textContent = pass
    ? `measured: ${conversion.length} conversions, ${accuracy.length} accuracy rows, ${gpu.length} draws`
    : `problems: ${problems.join("; ")}`;
  if (!pass) {
    console.error(`[subdivision] ${problems.join("; ")}`);
  }
  return {
    adapter,
    openSubdiv: osd !== undefined,
    settings,
    conversion,
    accuracy,
    reference,
    gpu,
    size,
    problems,
    pass,
  };
}

function describe(engine: Engine): string {
  const info = engine.gpu.adapter.info;
  return `${info.vendor} ${info.architecture} ${info.description}`;
}

// The tables.

const ms = (x: number) => (x < 10 ? x.toFixed(2) : x.toFixed(1));
const kib = (x: number) =>
  `${(x / 1024).toLocaleString("en-US", { maximumFractionDigits: 1 })} KiB`;
const mib = (x: number) => `${(x / 1048576).toFixed(2)} MiB`;
const bytes = (x: number) => (x >= 1048576 ? mib(x) : kib(x));
const mm = (x: number) => {
  if (!Number.isFinite(x)) {
    return "–";
  }
  const v = x * 1000;
  if (v === 0) {
    return "0";
  }
  if (v >= 0.01) {
    return `${v.toFixed(3)} mm`;
  }
  const e = Math.floor(Math.log10(v));
  return `${(v / 10 ** e).toFixed(1)} × 10^${e} mm`;
};

function table(id: string, head: string[], rows: (string | number)[][]): void {
  const t = $(id);
  t.replaceChildren();
  const tr = document.createElement("tr");
  for (const h of head) {
    const th = document.createElement("th");
    th.textContent = h;
    tr.append(th);
  }
  t.append(tr);
  for (const row of rows) {
    const r = document.createElement("tr");
    row.forEach((cell, i) => {
      const td = document.createElement("td");
      td.textContent =
        typeof cell === "number" ? cell.toLocaleString("en-US") : cell;
      if (i < 2) {
        td.className = "text";
      }
      r.append(td);
    });
    t.append(r);
  }
}

function renderSetup(
  settings: SubdivisionResult["settings"],
  meshes: ControlMesh[],
): void {
  const setup = $("setup");
  setup.replaceChildren();
  const dl = document.createElement("table");
  for (const [k, v] of Object.entries(settings)) {
    const tr = document.createElement("tr");
    const a = document.createElement("td");
    a.className = "text";
    a.textContent = k;
    const b = document.createElement("td");
    b.className = "text";
    b.textContent = String(v);
    tr.append(a, b);
    dl.append(tr);
  }
  const data = document.createElement("table");
  const head = document.createElement("tr");
  for (const h of ["model", "faces", "vertices", "what it tests"]) {
    const th = document.createElement("th");
    th.textContent = h;
    head.append(th);
  }
  data.append(head);
  for (const m of meshes) {
    const tr = document.createElement("tr");
    for (const [i, value] of [
      m.name,
      (m.indices.length / 4).toLocaleString("en-US"),
      (m.positions.length / 3).toLocaleString("en-US"),
      m.note,
    ].entries()) {
      const td = document.createElement("td");
      td.textContent = value;
      if (i !== 1 && i !== 2) {
        td.className = "text";
      }
      tr.append(td);
    }
    data.append(tr);
  }
  setup.append(dl, data);
}

function renderConversion(rows: ConversionRow[]): void {
  $("conversion-note").textContent =
    "Main thread, one cage at a time. Time is the first run, then the median of the next " +
    `${RUNS}. The two peak and held columns count different things and can't be compared: for TypeScript, ` +
    "the typed arrays alive at once (not the JavaScript heap: the adjacency maps and number arrays are left out); " +
    "for OpenSubdiv, how far malloc's footprint grew, and what it holds with the result alive. " +
    "The comparison of the two is spikes/subdivision/memory.mjs (peak resident set of a fresh process each). " +
    "OpenSubdiv's stages: topology, refine, patch table, points (refined and local), Bézier.";
  table(
    "conversion",
    [
      "model",
      "route",
      "level",
      "patches",
      "end caps",
      "first, ms",
      "median, ms",
      "stages, ms",
      "peak",
      "held",
    ],
    rows.map((r) => [
      r.model,
      r.route,
      r.level,
      r.patches,
      r.caps ?? "–",
      ms(r.firstMs),
      ms(r.medianMs),
      r.stagesMs ? Object.values(r.stagesMs).map(ms).join(" / ") : "–",
      bytes(r.peakBytes),
      bytes(r.heldBytes),
    ]),
  );
}

function renderAccuracy(rows: AccuracyRow[], reference: ReferenceRow[]): void {
  $("accuracy-note").textContent =
    `Each route's surface at the same (face, u, v) as the reference (OpenSubdiv, Gregory end caps, level ${REFERENCE_LEVEL}), ` +
    `at a 6 × 6 grid per face and at points approaching each corner down to 2⁻¹² of the face, in mm on cages about 2 m across. ` +
    `A distance at the same parameters bounds the distance between the surfaces from above. ` +
    `At the cage's vertices, the limit position is known exactly, so that column is against it. ` +
    `The reference's own spread (against its build two levels shallower): ${reference
      .map((r) => `${r.model} ${mm(r.spread)}`)
      .join(", ")}; at the vertices, at most ${mm(
      Math.max(...reference.map((r) => r.cornerDistance)),
    )}. A route's distance below the spread can't be told from zero.`;
  table(
    "accuracy",
    [
      "model",
      "route",
      "level",
      "max",
      "RMS",
      "max / diagonal",
      "normals, max °",
      "at vertices",
    ],
    rows.map((r) => [
      r.model,
      r.route,
      r.level,
      mm(r.maxDistance),
      mm(r.rmsDistance),
      r.relative.toExponential(1).replace("e", " × 10^"),
      r.maxAngle.toFixed(3),
      mm(r.cornerDistance),
    ]),
  );
}

function renderGpu(rows: GpuRow[]): void {
  $("gpu-note").textContent =
    `Each route's patches as a b-rep form (one face per patch, untrimmed), drawn by the GPU's patch path at ${ERROR_PIXELS} px ` +
    `into ${WIDTH} × ${HEIGHT}, the camera 1.6 cage diagonals away. Times are the engine's smoothed figures after 90 ticks. ` +
    "Cracks between patches of different depths are not handled here (the patch path dices each face on its own).";
  table(
    "gpu",
    [
      "model",
      "route",
      "level",
      "patches",
      "cells diced",
      "addBrep, ms",
      "CPU tick, ms",
      "GPU tick, ms",
      "cull / dice / opaque, ms",
    ],
    rows.map((r) =>
      r.notDrawn
        ? [
            r.model,
            r.route,
            r.level,
            r.patches,
            "not drawn",
            "–",
            "–",
            "–",
            r.notDrawn,
          ]
        : [
            r.model,
            r.route,
            r.level,
            r.patches,
            r.cells,
            ms(r.addMs),
            ms(r.cpuFrameMs),
            r.gpuMs === null ? "n/a (no timestamp-query)" : ms(r.gpuMs),
            ["cull", "dice", "opaque"]
              .map((k) => (r.passes[k] === undefined ? "–" : ms(r.passes[k]!)))
              .join(" / "),
          ],
    ),
  );
}

function renderSize(rows: SizeRow[]): void {
  table(
    "size",
    ["OpenSubdiv build", "WebAssembly", "gzip", "loader (JavaScript)", "gzip"],
    rows.map((r) => [
      r.build,
      bytes(r.wasmBytes),
      bytes(r.wasmGzip),
      bytes(r.loaderBytes),
      bytes(r.loaderGzip),
    ]),
  );
}

export const harness: Harness = {
  mount(element) {
    root = element;
    root.innerHTML = TEMPLATE;
    return { run: runSubdivision, dispose: () => stop(active) };
  },
};
