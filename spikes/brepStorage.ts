// CS-576's Lab page (`dyno lab brepStorage`): B-rep tiles as pre-split
// Bézier patches (BENTLEY_brep today) or as NURBS split on the client, on the
// same models, and the USD path's read time. A decision tool: the page
// states its data, settings and costs, and the decision it asks
// (docs/design/brep-tile-storage-spike.md). Needs setup's store served by the
// dev server: /occt/ and /step-samples/ (NIST through Open CASCADE), and
// /smlib/ (SMLib solids). A model set whose files aren't served is skipped
// and named under problems.
import "../lab/harness.css";
import type { Harness } from "../lab/harness.ts";
import type { BrepForm } from "../packages/core/src/brep/index.ts";
import { OcctKernel } from "../packages/core/src/brep/occt.ts";
import { SmlibKernel } from "../packages/core/src/brep/smlib.ts";
import { validateBrep } from "../packages/core/src/brep/validate.ts";
import { CapacityError } from "../packages/core/src/scene/CapacityError.ts";
import {
  Engine,
  OffscreenTarget,
  UNITLESS_EXPOSURE,
  type View,
} from "../packages/core/src/index.ts";
import {
  SMLIB_SHAPES,
  STEP_MODELS,
  readUsdText,
  smlibModel,
  stepModel,
  usdTextOf,
  type Model,
} from "./brep-storage/models.ts";
import {
  decodeBezier,
  decodeNurbs,
  encodeBezier,
  encodeNurbs,
  formDifference,
  storageCounts,
  tileBuffer,
  tileBytes,
  type Tile,
} from "./brep-storage/tile.ts";
import { brepArrayPrims, readBrepArray } from "./brep-storage/usdBrep.ts";
import { loadLayers, Stage } from "./usd-subset/compose.ts";

/** Timed runs after the warm-up ones, per model and storage. */
const RUNS = 21;
const WARMUP = 3;
/** Each timed sample lasts at least this long, ms, by repeating the run. */
const SAMPLE_MS = 5;
const MAX_REPEATS = 256;
/** The GPU's pixel error target, as in the b-rep examples. */
const ERROR_PIXELS = 0.5;
const WIDTH = 1024;
const HEIGHT = 768;
/** Render space: the model's draw origin, 6,378 km out, as the b-rep spikes do. */
const ORIGIN = Float64Array.of(6_378_137, 0, 0);
/** Ticks drawn before the GPU's time is read, then ticks spaced out so timestamp queries land. */
const SETTLE_TICKS = 60;
const READ_TICKS = 8;

const TEMPLATE = `
<h1>B-rep tiles: NURBS or pre-split Bézier patches?</h1>
<p>
  The decision (CS-576, for CS-304): store a b-rep's free-form surfaces and curves in
  tiles as the rational Bézier patches and segments the GPU draws (BENTLEY_brep today),
  or as the NURBS they come from, split on the client as a tile loads. Both are exact:
  the NURBS tile decodes to the same form, array for array. They differ in bytes per
  tile and in the client's work; the GPU draws the same patches either way.
</p>
<div class="status">Run to measure on this machine.</div>
<div data-id="setup"></div>
<h2>Bytes per tile</h2>
<p data-id="bytes-note"></p>
<table data-id="bytes"></table>
<h2>Client decode and split</h2>
<p data-id="decode-note"></p>
<table data-id="decode"></table>
<h2>GPU tessellation</h2>
<p data-id="gpu-note"></p>
<table data-id="gpu"></table>
<h2>Reading USD's B-reps without OpenUSD</h2>
<p data-id="usd-note"></p>
<table data-id="usd"></table>`;

interface BytesRow {
  set: string;
  model: string;
  faces: number;
  nurbsSurfaces: number;
  patches: number;
  nurbsCurves: number;
  segments: number;
  bezier: { raw: number; gzip: number; brotli: number | null };
  nurbs: { raw: number; gzip: number; brotli: number | null };
}

interface DecodeRow {
  model: string;
  storage: "bezier" | "nurbs, engine split" | "nurbs, direct split";
  firstMs: number;
  medianMs: number;
  p90Ms: number;
  /** "identical", "equal to rounding" or the first difference. */
  same: string;
  /** Back-to-back runs per timed sample. */
  repeats: number;
}

interface GpuRow {
  model: string;
  storage: "bezier" | "nurbs";
  patches: number;
  cells: number;
  addMs: number;
  gpuMs: number | null;
  passes: Record<string, number>;
  notDrawn?: string;
}

interface UsdRow {
  model: string;
  uvCurves: boolean;
  textBytes: number;
  faces: number;
  /** The subset reader: parsing the layer and composing the stage. */
  composeMs: number;
  /** usdBrep.ts: BrepArray to the form, pcurves projected when the file has none. */
  buildMs: number;
  projectionError: number;
  problems: number;
  refused: string;
}

export interface BrepStorageResult {
  adapter: string;
  settings: Record<string, number | string>;
  models: { set: string; name: string; what: string }[];
  bytes: BytesRow[];
  decode: DecodeRow[];
  gpu: GpuRow[];
  usd: UsdRow[];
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

const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
const median = (xs: number[]) => sorted(xs)[Math.floor(xs.length / 2)]!;
const p90 = (xs: number[]) => sorted(xs)[Math.floor(xs.length * 0.9)]!;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Collects garbage where the runner allows it (--expose-gc), so a timing doesn't pay for the last one's. */
function collect(): void {
  (globalThis as { gc?: () => void }).gc?.();
}

async function compressed(
  bytes: Uint8Array,
  format: string,
): Promise<number | null> {
  try {
    const stream = new Blob([bytes as BlobPart])
      .stream()
      .pipeThrough(new CompressionStream(format as CompressionFormat));
    return (await new Response(stream).arrayBuffer()).byteLength;
  } catch {
    return null; // this browser doesn't offer the format
  }
}

/**
 * Times `run`: the first (cold) run, then RUNS samples after WARMUP untimed
 * runs, each sample the mean of enough back-to-back runs to last
 * SAMPLE_MS, since a page that isn't cross-origin isolated reads the clock
 * in 0.1 ms steps. Returns the first run, and the samples' median and 90th
 * percentile, ms per run, and the runs per sample.
 */
function time(run: () => unknown): {
  first: number;
  median: number;
  p90: number;
  repeats: number;
} {
  collect();
  const t0 = performance.now();
  run();
  const first = performance.now() - t0;
  for (let i = 1; i < WARMUP; i++) {
    run();
  }
  // Calibrate the repeats from a warm batch.
  let repeats = 1;
  for (;;) {
    const s = performance.now();
    for (let k = 0; k < repeats; k++) {
      run();
    }
    const took = performance.now() - s;
    if (took >= SAMPLE_MS || repeats >= MAX_REPEATS) {
      break;
    }
    repeats = Math.min(MAX_REPEATS, repeats * 2);
  }
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const s = performance.now();
    for (let k = 0; k < repeats; k++) {
      run();
    }
    times.push((performance.now() - s) / repeats);
  }
  return { first, median: median(times), p90: p90(times), repeats };
}

async function loadModels(
  problems: string[],
  status: Element,
): Promise<{
  models: Model[];
  smlib: Model[];
}> {
  const models: Model[] = [];
  const smlib: Model[] = [];
  status.textContent = "loading Open CASCADE and NIST's models…";
  try {
    const kernel = await OcctKernel.load();
    for (const m of STEP_MODELS) {
      const response = await fetch(`/step-samples/${m.file}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (
        !response.ok ||
        !new TextDecoder()
          .decode(bytes.subarray(0, 16))
          .includes("ISO-10303-21")
      ) {
        problems.push(
          `${m.name}: /step-samples/${m.file} isn't served (npm run setup)`,
        );
        continue;
      }
      models.push(stepModel(kernel, m.name, m.what, bytes));
    }
  } catch (error) {
    problems.push(
      `Open CASCADE didn't load from /occt/ (npm run setup): ${String(error)}`,
    );
  }
  status.textContent = "loading SMLib and making its solids…";
  try {
    const kernel = await SmlibKernel.load();
    for (const shape of SMLIB_SHAPES) {
      try {
        const m = smlibModel(kernel, shape);
        models.push(m);
        smlib.push(m);
      } catch (error) {
        problems.push(`SMLib ${shape.name}: ${String(error)}`);
      }
    }
  } catch (error) {
    problems.push(
      `SMLib didn't load from /smlib/ (npm run setup): ${String(error)}`,
    );
  }
  return { models, smlib };
}

function bounds(forms: readonly BrepForm[]): {
  center: number[];
  diagonal: number;
} {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const f of forms) {
    for (let i = 0; i < f.vertexPosition.length; i++) {
      min[i % 3] = Math.min(min[i % 3]!, f.vertexPosition[i]!);
      max[i % 3] = Math.max(max[i % 3]!, f.vertexPosition[i]!);
    }
  }
  return {
    center: min.map((a, k) => (a + max[k]!) / 2),
    diagonal: Math.hypot(...min.map((a, k) => max[k]! - a)),
  };
}

function placeCamera(view: View, forms: readonly BrepForm[]): void {
  const { center, diagonal } = bounds(forms);
  const distance = 1.6 * diagonal;
  const dir = [0.55, 0.45, 0.7];
  const l = Math.hypot(...dir);
  view.camera.position.set([
    ORIGIN[0]! + center[0]! + (dir[0]! / l) * distance,
    ORIGIN[1]! + center[1]! + (dir[1]! / l) * distance,
    ORIGIN[2]! + center[2]! + (dir[2]! / l) * distance,
  ]);
  view.camera.direction.set([-dir[0]! / l, -dir[1]! / l, -dir[2]! / l]);
  view.camera.orient(Float64Array.of(0, 0, 1));
}

/** Draws a model's forms alone and reads the GPU's time once it has settled. */
async function draw(
  engine: Engine,
  model: string,
  storage: GpuRow["storage"],
  forms: readonly BrepForm[],
  lost: () => void,
): Promise<GpuRow> {
  const world = engine.createWorld({
    maxDraws: 8,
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
    model,
    storage,
    patches: forms.reduce((n, f) => n + f.patchDegree.length / 2, 0),
    cells: 0,
    addMs: 0,
    gpuMs: null,
    passes: {},
  };
  const breps: ReturnType<typeof world.addBrep>[] = [];
  try {
    placeCamera(view, forms);
    const start = performance.now();
    try {
      for (const form of forms) {
        breps.push(
          world.addBrep(form, {
            origin: ORIGIN,
            errorPixels: ERROR_PIXELS,
            maxChunks: 1 << 18,
          }),
        );
      }
    } catch (error) {
      if (error instanceof CapacityError) {
        row.notDrawn = error.message;
        return row;
      }
      throw error;
    }
    row.addMs = performance.now() - start;
    for (let k = 0; k < SETTLE_TICKS; k++) {
      engine.renderFrame();
      await sleep(0);
      lost();
    }
    for (let k = 0; k < READ_TICKS; k++) {
      await sleep(100);
      engine.renderFrame();
    }
    lost();
    const stats = await world.readPatchStats();
    row.cells = stats.reduce((n, s) => n + (s?.cells ?? 0), 0);
    const gpuMs = engine.stats.gpuMs;
    row.gpuMs = Number.isNaN(gpuMs) ? null : gpuMs;
    for (const name of ["cull", "dice", "opaque"]) {
      const value = engine.gpuPasses[name];
      if (value !== undefined) {
        row.passes[name] = value;
      }
    }
  } finally {
    engine.removeView(view);
    for (const b of breps) {
      world.removeBrep(b);
    }
    world.destroy();
  }
  return row;
}

async function runBrepStorage(): Promise<BrepStorageResult> {
  const status = root.querySelector(".status")!;
  for (const id of ["bytes", "decode", "gpu", "usd"]) {
    $(id).replaceChildren();
  }
  const problems: string[] = [];
  const { models, smlib } = await loadModels(problems, status);
  const settings: BrepStorageResult["settings"] = {
    "timed runs (after warm-up runs)": `${RUNS} (after ${WARMUP})`,
    timing: `main thread, performance.now(); each sample the mean of back-to-back runs lasting ${SAMPLE_MS} ms or more (the clock reads in 0.1 ms steps); median and 90th percentile of the samples`,
    "Bézier storage":
      "BENTLEY_brep as packages/core/src/brep/gltf.ts writes it, read by readBrepExtension",
    "NURBS storage":
      "the same, with NURBS surfaces and curves as degrees, counts, knots, x y z and weights (when rational); read, then split",
    splits:
      "engine: nurbsSurfaceToPatches and nurbsCurveToSegments; direct: The NURBS Book A5.6 (spikes/brep-storage/decompose.ts)",
    compression:
      "gzip by the browser's CompressionStream; Brotli where it's offered (spikes/brep-storage/bytes.ts gives Brotli in Node)",
    "GPU error target, px": ERROR_PIXELS,
    "GPU target, px": `${WIDTH} × ${HEIGHT}`,
    "GPU timing": `${SETTLE_TICKS} ticks to settle, then ${READ_TICKS} spaced 100 ms; engine.stats.gpuMs and its passes`,
  };
  renderSetup(settings, models);

  // Bytes and decoding, one model at a time.
  const bytes: BytesRow[] = [];
  const decode: DecodeRow[] = [];
  const decoded = new Map<string, { bezier: BrepForm[]; nurbs: BrepForm[] }>();
  for (const m of models) {
    status.textContent = `encoding and decoding ${m.name}…`;
    await sleep(0);
    const bz: Tile = encodeBezier(m.forms);
    const nb: Tile = encodeNurbs(m.forms, m.sources);
    const counts = m.forms.map((f, i) => storageCounts(f, m.sources[i]!));
    const sum = (k: keyof (typeof counts)[number]) =>
      counts.reduce((n, c) => n + c[k], 0);
    const bzBuffer = tileBuffer(bz);
    const nbBuffer = tileBuffer(nb);
    bytes.push({
      set: m.set,
      model: m.name,
      faces: sum("faces"),
      nurbsSurfaces: sum("nurbsSurfaces"),
      patches: sum("patches"),
      nurbsCurves: sum("nurbsCurves"),
      segments: sum("segments"),
      bezier: {
        raw: tileBytes(bz).total,
        gzip: (await compressed(bzBuffer, "gzip"))!,
        brotli: await compressed(bzBuffer, "brotli"),
      },
      nurbs: {
        raw: tileBytes(nb).total,
        gzip: (await compressed(nbBuffer, "gzip"))!,
        brotli: await compressed(nbBuffer, "brotli"),
      },
    });
    renderBytes(bytes);

    let bezierForms: BrepForm[] = [];
    let nurbsForms: BrepForm[] = [];
    const same = (forms: BrepForm[], tolerance: number) => {
      for (let i = 0; i < m.forms.length; i++) {
        const d = formDifference(m.forms[i]!, forms[i]!, tolerance);
        if (d) {
          return d;
        }
      }
      return tolerance === 0 ? "identical" : "equal to rounding";
    };
    const tb = time(() => {
      bezierForms = decodeBezier(bz);
    });
    decode.push({
      model: m.name,
      storage: "bezier",
      firstMs: tb.first,
      medianMs: tb.median,
      p90Ms: tb.p90,
      same: same(bezierForms, 0),
      repeats: tb.repeats,
    });
    const te = time(() => {
      nurbsForms = decodeNurbs(nb, "engine");
    });
    decode.push({
      model: m.name,
      storage: "nurbs, engine split",
      firstMs: te.first,
      medianMs: te.median,
      p90Ms: te.p90,
      same: same(nurbsForms, 0),
      repeats: te.repeats,
    });
    let directForms: BrepForm[] = [];
    const td = time(() => {
      directForms = decodeNurbs(nb, "direct");
    });
    decode.push({
      model: m.name,
      storage: "nurbs, direct split",
      firstMs: td.first,
      medianMs: td.median,
      p90Ms: td.p90,
      same: same(directForms, 1e-12),
      repeats: td.repeats,
    });
    for (const row of decode.slice(-3)) {
      if (row.same !== "identical" && row.same !== "equal to rounding") {
        problems.push(
          `${m.name} (${row.storage}): decodes to a different form: ${row.same}`,
        );
      }
    }
    decoded.set(m.name, { bezier: bezierForms, nurbs: nurbsForms });
    renderDecode(decode);
  }

  // The USD path: SMLib's solids as BrepArray text, read back.
  const usd: UsdRow[] = [];
  for (const m of smlib) {
    for (const uvCurves of [true, false]) {
      status.textContent = `reading ${m.name} back from USD${uvCurves ? "" : " (no UV curves)"}…`;
      await sleep(0);
      const text = usdTextOf(m, uvCurves);
      const encoded = new TextEncoder().encode(text);
      const io = {
        read: (p: string) =>
          Promise.resolve(p === "r.usda" ? encoded : undefined),
        exists: (p: string) => Promise.resolve(p === "r.usda"),
      };
      // Composing is asynchronous only in its I/O, which is in memory here: time it whole.
      const composeTimes: number[] = [];
      let prim;
      const COMPOSE_REPEATS = 8;
      for (let i = 0; i < WARMUP + RUNS; i++) {
        const s = performance.now();
        for (let k = 0; k < COMPOSE_REPEATS; k++) {
          const stage = new Stage(await loadLayers("r.usda", io), "r.usda");
          prim = brepArrayPrims(stage.compose())[0];
        }
        if (i >= WARMUP) {
          composeTimes.push((performance.now() - s) / COMPOSE_REPEATS);
        }
      }
      let result: ReturnType<typeof readBrepArray> | undefined;
      const tbuild = time(() => {
        result = readBrepArray(prim!, { metersPerUnit: 1 });
      });
      const form = result?.forms[0];
      usd.push({
        model: m.name,
        uvCurves,
        textBytes: encoded.length,
        faces: form?.faceSurface.length ?? 0,
        composeMs: median(composeTimes),
        buildMs: tbuild.median,
        projectionError: result?.projectionError ?? 0,
        problems: form ? validateBrep(form).length : -1,
        refused: result?.refused.map((r) => r.reason).join("; ") ?? "",
      });
      renderUsd(usd);
    }
  }
  // readUsdText is the path a host would call; check it agrees with the timed one.
  if (smlib[0]) {
    const check = await readUsdText(usdTextOf(smlib[0], true));
    if (check.results[0]?.forms.length !== 1) {
      problems.push("readUsdText didn't read the first SMLib solid back");
    }
  }

  // The GPU: both decoded forms of each model, drawn alone.
  status.textContent = "starting the GPU…";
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
  const info = engine.gpu.adapter.info;
  const adapter = `${info.vendor} ${info.architecture} ${info.description}`;
  try {
    for (const m of models) {
      const forms = decoded.get(m.name)!;
      for (const storage of ["bezier", "nurbs"] as const) {
        status.textContent = `drawing ${m.name} (${storage})…`;
        gpu.push(await draw(engine, m.name, storage, forms[storage], lost));
        renderGpu(gpu);
      }
    }
  } finally {
    engine.gpu.device.removeEventListener("uncapturederror", onError);
    stop(engine);
  }
  if (gpuErrors.length) {
    problems.push(`GPU errors: ${gpuErrors.slice(0, 3).join(" | ")}`);
  }
  for (const row of gpu) {
    if (row.cells === 0 && !row.notDrawn && row.patches > 0) {
      problems.push(`${row.model} (${row.storage}): nothing diced`);
    }
  }

  const pass = problems.length === 0 && models.length > 0;
  status.textContent = pass
    ? `measured: ${models.length} models, ${decode.length} decodes, ${gpu.length} draws, ${usd.length} USD reads`
    : `problems: ${problems.join("; ")}`;
  if (!pass) {
    console.error(`[brepStorage] ${problems.join("; ")}`);
  }
  return {
    adapter,
    settings,
    models: models.map((m) => ({ set: m.set, name: m.name, what: m.what })),
    bytes,
    decode,
    gpu,
    usd,
    problems,
    pass,
  };
}

// The tables.

const ms = (x: number) => (x < 10 ? x.toFixed(3) : x.toFixed(1));
const kib = (x: number) =>
  `${(x / 1024).toLocaleString("en-US", { maximumFractionDigits: 1 })} KiB`;
const ratio = (a: number, b: number) => `${((100 * a) / b).toFixed(0)} %`;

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
  settings: BrepStorageResult["settings"],
  models: readonly Model[],
): void {
  const setup = $("setup");
  setup.replaceChildren();
  const t = document.createElement("table");
  const rows: [string, string][] = [
    ...Object.entries(settings).map(
      ([k, v]) => [k, String(v)] as [string, string],
    ),
    ...models.map((m) => [`${m.set}: ${m.name}`, m.what] as [string, string]),
  ];
  for (const [k, v] of rows) {
    const tr = document.createElement("tr");
    for (const text of [k, v]) {
      const td = document.createElement("td");
      td.className = "text";
      td.textContent = text;
      tr.append(td);
    }
    t.append(tr);
  }
  setup.append(t);
}

function renderBytes(rows: BytesRow[]): void {
  $("bytes-note").textContent =
    "One tile per model: the b-rep extension's JSON and binary chunk, without the fallback mesh (the same in both). NURBS surfaces → patches and NURBS curves → segments say how much the split multiplies.";
  table(
    "bytes",
    [
      "model",
      "set",
      "faces",
      "NURBS surfaces → patches",
      "NURBS curves → segments",
      "Bézier",
      "NURBS",
      "NURBS / Bézier",
      "Bézier, gzip",
      "NURBS, gzip",
      "Bézier, Brotli",
      "NURBS, Brotli",
    ],
    rows.map((r) => [
      r.model,
      r.set,
      r.faces,
      `${r.nurbsSurfaces} → ${r.patches}`,
      `${r.nurbsCurves} → ${r.segments}`,
      kib(r.bezier.raw),
      kib(r.nurbs.raw),
      ratio(r.nurbs.raw, r.bezier.raw),
      kib(r.bezier.gzip),
      kib(r.nurbs.gzip),
      r.bezier.brotli === null ? "n/a" : kib(r.bezier.brotli),
      r.nurbs.brotli === null ? "n/a" : kib(r.nurbs.brotli),
    ]),
  );
}

function renderDecode(rows: DecodeRow[]): void {
  $("decode-note").textContent =
    "From the tile's bytes to the form the engine draws, on the main thread. A shipped loader does this in a content worker; the ratio between the rows is what carries over.";
  table(
    "decode",
    [
      "model",
      "storage",
      "first, ms",
      "median, ms",
      "90th percentile, ms",
      "runs per sample",
      "same form as the source",
    ],
    rows.map((r) => [
      r.model,
      r.storage,
      ms(r.firstMs),
      ms(r.medianMs),
      ms(r.p90Ms),
      r.repeats,
      r.same,
    ]),
  );
}

function renderGpu(rows: GpuRow[]): void {
  $("gpu-note").textContent =
    "Each model's decoded forms drawn alone at the same view; the two storages give the same patches, so this checks that nothing differs once loaded.";
  table(
    "gpu",
    [
      "model",
      "storage",
      "patches",
      "cells diced",
      "addBrep, ms",
      "GPU, ms",
      "cull, ms",
      "dice, ms",
      "opaque, ms",
    ],
    rows.map((r) => [
      r.model,
      r.storage,
      r.patches,
      r.notDrawn ? `not drawn: ${r.notDrawn}` : r.cells,
      ms(r.addMs),
      r.gpuMs === null ? "n/a (no timestamp-query)" : ms(r.gpuMs),
      r.passes.cull === undefined ? "n/a" : ms(r.passes.cull),
      r.passes.dice === undefined ? "n/a" : ms(r.passes.dice),
      r.passes.opaque === undefined ? "n/a" : ms(r.passes.opaque),
    ]),
  );
}

function renderUsd(rows: UsdRow[]): void {
  $("usd-note").textContent =
    "SMLib's solids written as USD BrepArray text (usd-brep's schema), with and without UV trim curves, read back with the TypeScript subset reader and spikes/brep-storage/usdBrep.ts. Without UV curves, every edge is projected onto its faces.";
  table(
    "usd",
    [
      "model",
      "UV curves",
      "text",
      "faces",
      "compose, ms",
      "build form, ms",
      "pcurve error, m",
      "validation problems",
      "refused",
    ],
    rows.map((r) => [
      r.model,
      r.uvCurves ? "in the file" : "projected",
      kib(r.textBytes),
      r.faces,
      ms(r.composeMs),
      ms(r.buildMs),
      r.projectionError.toExponential(1),
      r.problems < 0 ? "n/a" : r.problems,
      r.refused || "no",
    ]),
  );
}

export const harness: Harness = {
  mount(element) {
    root = element;
    root.innerHTML = TEMPLATE;
    return { run: runBrepStorage, dispose: () => stop(active) };
  },
};
