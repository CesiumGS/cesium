// CS-2004's instrument: cesium-runtime's WebAssembly module, what it costs a
// page to compile and run, and what its build settings buy (`dyno lab
// runtimeModule`, `dyno measure start lab runtimeModule [--commit <rev>]`).
//
// Two parts:
//
// - Builds. The module as shipped, and each build variant listed in
//   cesium-runtime/target/variants/variants.json, when that file exists (the
//   variants are build outputs, made on this machine and never committed;
//   cesium-runtime/crates/text/README.md says how they were made). For each:
//   its size, raw and gzip; its compile (`WebAssembly.compile` on the page)
//   and instantiation; and its jobs, run on the page through the job types'
//   module with that build pinned: a large tileset JSON's decode, a font's
//   glyph table, and a label job of 4,096 labels. A variant that names a
//   math module (the math crate's `math_wasm` example, built the same way)
//   also times the math crate's seeded run, every elementary function over
//   2,048 inputs each.
// - Workers. The engine's worker pool as it runs the runtime's job types:
//   three job types on every worker of a new pool, from the first submit to
//   the last answer, for a pool of one worker and of four. The Lab's runner
//   reads the renderer's memory before and after each (`runtimeModuleSuite`
//   in bench/suite/commands/lab.mjs), so the per-worker cost is the
//   difference between the two pools, divided by three.
//
// Every job's answer is checked. Times are medians; the first run of each
// build is reported apart where a cache could serve it.
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  STYLING_GLYPH_TABLE_JOB,
  STYLING_SHAPE_LABELS_JOB,
  STYLING_SCALE_JOB,
  stylingRuntimeModules,
} from "../packages/core/src/io/stylingRuntime.ts";
import {
  TILESET_DECODE_JOB,
  decodeTilesetJson,
} from "../packages/core/src/io/tilesetDecode.ts";
import { makeLargeTileset } from "./suite/largeTileset.ts";
import type { Harness } from "../lab/harness.ts";

const COMPILES = 7;
const DECODES = 5;
const GLYPH_TABLES = 15;
const LABEL_JOBS = 15;
const MATH_RUNS = 9;
const LABELS = 4096;
const FONT_URL = "/cesium-runtime/wasm/fonts/NotoSans-Latin-Regular.ttf";
const VARIANTS_URL = "/cesium-runtime/target/variants/";

function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

async function bytesOf(url: string | URL): Promise<ArrayBuffer> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`${String(url)}: HTTP ${response.status}`);
  }
  return response.arrayBuffer();
}

async function gzipSize(bytes: ArrayBuffer): Promise<number> {
  const gzipped = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return (await new Response(gzipped).arrayBuffer()).byteLength;
}

/** A build to measure: the module, and the math crate's module built the same way. */
interface Variant {
  readonly name: string;
  readonly wasm: string;
  readonly math?: string;
}

/** The shipped module, then the variants this machine built, if any. */
async function variants(): Promise<Variant[]> {
  const shipped = {
    name: "shipped",
    wasm: new URL(stylingRuntimeModules().wasm).href,
  };
  const response = await fetch(`${VARIANTS_URL}variants.json`, {
    cache: "no-store",
  });
  // A dev server answers a missing file with its page (a commit's snapshot
  // has no variants): only a JSON answer lists any.
  if (
    !response.ok ||
    !(response.headers.get("content-type") ?? "").includes("json")
  ) {
    return [shipped];
  }
  const listed = (await response.json()) as { variants: Variant[] };
  const base = new URL(VARIANTS_URL, location.href);
  return [
    shipped,
    ...listed.variants.map((v) => ({
      name: v.name,
      wasm: new URL(v.wasm, base).href,
      ...(v.math ? { math: new URL(v.math, base).href } : {}),
    })),
  ];
}

type Run = (
  payload: Record<string, unknown>,
  context: { fetch: (url: string) => Promise<Response> },
) => Promise<{ result: Record<string, unknown> }>;

/** The job types' module with `wasm` pinned, for job type `job`: its own instance. */
async function jobTypes(wasm: string, job: string): Promise<Run> {
  const url = new URL(stylingRuntimeModules().jobs);
  url.searchParams.set("cesium-runtime-wasm", wasm);
  if (job !== STYLING_SCALE_JOB) {
    url.searchParams.set("cesium-runtime-job", job);
  }
  const module = (await import(/* @vite-ignore */ url.href)) as {
    default: Run;
  };
  return module.default;
}

const context = { fetch: (url: string) => fetch(url) };

const WORDS = [
  "Main",
  "Street",
  "Avenue",
  "Harbor",
  "Lake",
  "North",
  "Ridge",
  "Mill",
  "Station",
  "Park",
  "Quay",
  "Fjord",
  "Wharf",
  "Ave",
  "Boulevard",
  "Saint",
];

/** A label job's payload: point, centered and line labels with words from a seed. */
function labelsPayload(font: Uint8Array, count: number) {
  const encoder = new TextEncoder();
  let state = 2004;
  const next = () => (state = (state * 1103515245 + 12345) >>> 0);
  const texts = Array.from({ length: count }, () =>
    encoder.encode(
      Array.from(
        { length: 1 + (next() % 3) },
        () => WORDS[next() % WORDS.length],
      ).join(" "),
    ),
  );
  const textOffsets = new Uint32Array(count + 1);
  texts.forEach((t, i) => (textOffsets[i + 1] = textOffsets[i]! + t.length));
  const text = new Uint8Array(textOffsets[count]!);
  texts.forEach((t, i) => text.set(t, textOffsets[i]!));
  // Every eighth label runs along a 200-vertex line with a small wobble.
  const lineOffsets = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++) {
    lineOffsets[i + 1] = lineOffsets[i]! + (i % 8 === 7 ? 200 : 0);
  }
  const line = new Float64Array(lineOffsets[count]! * 2);
  for (let k = 0; k < line.length / 2; k++) {
    line[k * 2] = (k % 200) * 5;
    line[k * 2 + 1] = k % 2 === 0 ? 0 : 0.5;
  }
  return {
    font,
    text,
    textOffsets,
    anchors: Float64Array.from({ length: count * 3 }, (_, i) => i),
    featureKeys: Uint32Array.from({ length: count }, (_, i) => i),
    sizes: new Float32Array(count).fill(14),
    maxSizes: new Float32Array(count).fill(28),
    placements: Uint32Array.from({ length: count }, (_, i) =>
      i % 8 === 7 ? 2 : i % 2,
    ),
    lineOffsets,
    line,
    anchorDistances: new Float64Array(count).fill(500),
    unitsPerPixel: 1,
    padding: 0.25,
  };
}

async function timed<T>(work: () => Promise<T> | T): Promise<[number, T]> {
  const t0 = performance.now();
  const out = await work();
  return [performance.now() - t0, out];
}

async function measureVariant(
  variant: Variant,
  inputs: { font: Uint8Array; json: Uint8Array; tiles: number },
  failures: string[],
) {
  const bytes = await bytesOf(variant.wasm);
  const compiles: number[] = [];
  const instantiations: number[] = [];
  for (let i = 0; i < COMPILES; i++) {
    const [ms, module] = await timed(() => WebAssembly.compile(bytes));
    compiles.push(ms);
    const [msi] = await timed(() => WebAssembly.instantiate(module, {}));
    instantiations.push(msi);
  }

  const decode = await jobTypes(variant.wasm, TILESET_DECODE_JOB);
  const decodes: number[] = [];
  for (let i = 0; i < DECODES + 1; i++) {
    const [ms, out] = await timed(() =>
      decode({ json: inputs.json.slice() }, context),
    );
    if (i > 0) {
      decodes.push(ms);
    }
    const table = out.result.table as ArrayBuffer;
    if (!(table instanceof ArrayBuffer) || table.byteLength === 0) {
      failures.push(`${variant.name}: a tileset decode gave no table`);
    }
  }

  const glyphs = await jobTypes(variant.wasm, STYLING_GLYPH_TABLE_JOB);
  const tables: number[] = [];
  for (let i = 0; i < GLYPH_TABLES + 1; i++) {
    const [ms, out] = await timed(() => glyphs({ font: inputs.font }, context));
    if (i > 0) {
      tables.push(ms);
    }
    if ((out.result.advances as Float32Array).length < 300) {
      failures.push(`${variant.name}: a glyph table is short`);
    }
  }

  const labels = await jobTypes(variant.wasm, STYLING_SHAPE_LABELS_JOB);
  // The first label job on a fresh instance: the job types' module loaded,
  // the module fetched, compiled and instantiated, and every function the
  // job reaches compiled on its first call.
  const fresh = await jobTypes(
    `${variant.wasm}${variant.wasm.includes("?") ? "&" : "?"}fresh`,
    STYLING_SHAPE_LABELS_JOB,
  );
  const [firstLabelJobMs] = await timed(() =>
    fresh(labelsPayload(inputs.font, LABELS), context),
  );
  const labelJobs: number[] = [];
  for (let i = 0; i < LABEL_JOBS + 1; i++) {
    const payload = labelsPayload(inputs.font, LABELS);
    const [ms, out] = await timed(() => labels(payload, context));
    if (i > 0) {
      labelJobs.push(ms);
    }
    if ((out.result.candidateCount as Uint32Array).length !== LABELS) {
      failures.push(`${variant.name}: a label job lost labels`);
    }
  }

  let math: { medianMs: number | null; digest: number } | undefined;
  if (variant.math) {
    const { instance } = await WebAssembly.instantiate(
      await bytesOf(variant.math),
      {},
    );
    const seededRun = instance.exports.seeded_run as (
      seed: bigint,
      count: number,
      digests: number,
    ) => number;
    const runs: number[] = [];
    let digest = 0;
    for (let i = 0; i < MATH_RUNS + 1; i++) {
      const [ms, length] = await timed(() => seededRun(1812n, 2048, 1));
      if (i > 0) {
        runs.push(ms);
      }
      digest = length;
    }
    math = { medianMs: median(runs), digest };
  }

  return {
    name: variant.name,
    raw: bytes.byteLength,
    gzip: await gzipSize(bytes),
    compileMs: median(compiles),
    compileFirstMs: compiles[0] ?? null,
    instantiateMs: median(instantiations),
    tilesetDecodeMs: median(decodes),
    glyphTableMs: median(tables),
    shapeLabelsMs: median(labelJobs),
    firstLabelJobMs,
    ...(math ? { mathSeededMs: math.medianMs, mathOutput: math.digest } : {}),
  };
}

async function runBuilds(status: (text: string) => void) {
  status("Making the inputs…");
  const made = makeLargeTileset();
  const json = made.external((id) => `c/${id}.glb`);
  const font = new Uint8Array(await bytesOf(FONT_URL));
  const failures: string[] = [];
  const rows = [];
  for (const variant of await variants()) {
    status(`Build ${variant.name}…`);
    try {
      rows.push(
        await measureVariant(
          variant,
          { font, json, tiles: made.tiles },
          failures,
        ),
      );
    } catch (error) {
      failures.push(
        `${variant.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { tiles: made.tiles, labels: LABELS, rows, failures };
}

// The workers part: a new pool, three job types on every worker.

/** The pool the runner measures, between `start` and `stop`. */
let pool: WorkerPool | undefined;

/**
 * One cold batch: each of three job types (the tileset decode, the glyph
 * table and the label job), three jobs per worker, from the first submit to
 * the last answer. Not the scale job: under Vite's dev server its URL ends in
 * the module's `.wasm` URL, which Vite's WebAssembly fallback refuses.
 */
async function startWorkers(size: number) {
  pool?.destroy();
  pool = new WorkerPool(size);
  const runtime = pool.stylingRuntime();
  const font = new Uint8Array(await bytesOf(FONT_URL));
  const small = makeLargeTileset({ levels: 3, contentLevels: 1 });
  const json = small.external((id) => `c/${id}.glb`);
  const jobs: Promise<unknown>[] = [];
  const t0 = performance.now();
  for (let i = 0; i < 3 * size; i++) {
    jobs.push(
      decodeTilesetJson(pool, json.slice().buffer, { apply: (t) => t }).promise,
    );
    jobs.push(runtime.glyphTable(font).promise);
    jobs.push(runtime.shapeLabels(labelsPayload(font, 16)).promise);
  }
  const settled = await Promise.allSettled(jobs);
  const ms = performance.now() - t0;
  const failed = settled.filter((s) => s.status === "rejected").length;
  return { workers: size, jobs: jobs.length, failed, coldBatchMs: ms };
}

function stopWorkers(): void {
  pool?.destroy();
  pool = undefined;
}

const ms = (n: number | null | undefined): string =>
  n === null || n === undefined ? "–" : `${n.toFixed(1)} ms`;
const kib = (n: number): string => `${(n / 1024).toFixed(1)} KiB`;

function render(
  table: HTMLTableElement,
  result: Awaited<ReturnType<typeof runBuilds>>,
): void {
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of [
    "Build",
    "Size (gzip)",
    "Compile",
    "Tileset decode",
    "Glyph table",
    "Labels",
    "Math",
  ]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headRow.append(th);
  }
  head.append(headRow);
  const body = document.createElement("tbody");
  for (const row of result.rows) {
    const tr = document.createElement("tr");
    const cells = [
      row.name,
      `${kib(row.raw)} (${kib(row.gzip)})`,
      ms(row.compileMs),
      ms(row.tilesetDecodeMs),
      ms(row.glyphTableMs),
      ms(row.shapeLabelsMs),
      "mathSeededMs" in row ? ms(row.mathSeededMs) : "–",
    ];
    for (const text of cells) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    body.append(tr);
  }
  table.replaceChildren(head, body);
}

export const harness: Harness = {
  mount(root) {
    const title = document.createElement("h1");
    title.textContent = "cesium-runtime's module";
    const note = document.createElement("p");
    note.textContent = `The runtime's WebAssembly module as shipped and each build variant made on this machine: its size, its compile on the page, and its jobs on the page (a large tileset JSON's decode, a font's glyph table, ${LABELS.toLocaleString("en-US")} labels). The Lab's runner also measures the worker pool's start and memory.`;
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
        const result = await runBuilds(status);
        render(table, result);
        status(result.failures.length === 0 ? "Done." : "Done, with problems.");
        return result;
      },
      entries: {
        runtimeModuleWorkersStart: (size: number) => startWorkers(size),
        runtimeModuleWorkersStop: () => stopWorkers(),
      },
      dispose: stopWorkers,
    };
  },
};
