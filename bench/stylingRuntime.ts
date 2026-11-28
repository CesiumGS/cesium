// CS-1324's instrument: the styling runtime's WebAssembly package, as 2.0
// ships it, in the Lab (`dyno lab stylingRuntime`, `dyno measure start lab
// stylingRuntime`). CS-1133 set no budget for its size or start time, so
// this records them:
//
// - size: the module and its job types' module as the page fetches them,
//   raw and gzip-compressed (the browser's CompressionStream; Brotli isn't
//   one of its formats);
// - start: on the engine's own content worker, already started and idle,
//   from the first `cesium-runtime:scale` job's submit to its answer: the
//   job types' module loaded, the WebAssembly fetched and instantiated, and
//   the job run on a transferred column. Each run uses a new pool, so a new
//   worker; the page's HTTP cache may serve the files after the first run,
//   so the first run is reported apart from the median;
// - a job: the same job again on that worker, once everything is loaded.
//
// The column is 65,536 values; every answer is checked.
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  STYLING_RUNTIME_VERSION,
  stylingRuntimeModules,
} from "../packages/core/src/io/stylingRuntime.ts";
import type { Harness } from "../lab/harness.ts";

const RUNS = 9;
const JOBS_PER_RUN = 5;
const COLUMN = 65_536;

interface FileSize {
  raw: number;
  gzip: number;
}

async function sizeOf(url: string | URL): Promise<FileSize> {
  const bytes = await (await fetch(url, { cache: "no-store" })).arrayBuffer();
  const gzipped = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const gzip = (await new Response(gzipped).arrayBuffer()).byteLength;
  return { raw: bytes.byteLength, gzip };
}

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

/** Waits until the pool's one worker answers, so a run times the runtime, not the worker's start. */
async function started(pool: WorkerPool): Promise<void> {
  pool.warm();
  // The content worker refuses an unknown type once its module is loaded.
  await pool.request("cesium-runtime:not-a-job", {}).catch(() => {});
}

/** A column 0, 1, 2…, scaled by 2 on a worker; true when every answer is right. */
async function scaleOnce(
  pool: WorkerPool,
): Promise<{ ms: number; ok: boolean; version: string }> {
  const values = new Float32Array(COLUMN);
  for (let i = 0; i < COLUMN; i++) {
    values[i] = i;
  }
  const t0 = performance.now();
  const out = await pool.stylingRuntime().scale(values, 2).promise;
  const ms = performance.now() - t0;
  let ok = out.values.length === COLUMN;
  for (let i = 0; ok && i < COLUMN; i++) {
    ok = out.values[i] === i * 2;
  }
  return { ms, ok, version: out.version };
}

async function runStylingRuntime(status: (text: string) => void) {
  const modules = stylingRuntimeModules();
  status("Sizing the package's files…");
  const wasm = await sizeOf(modules.wasm);
  const jobs = await sizeOf(modules.jobs);
  const starts: number[] = [];
  const warmJobs: number[] = [];
  const failures: string[] = [];
  let version = "";
  for (let run = 0; run < RUNS; run++) {
    status(`Run ${run + 1} of ${RUNS}…`);
    const pool = new WorkerPool(1);
    try {
      await started(pool);
      const first = await scaleOnce(pool);
      starts.push(first.ms);
      version = first.version;
      if (!first.ok) {
        failures.push(`run ${run + 1}: a wrong answer on the first job`);
      }
      for (let j = 0; j < JOBS_PER_RUN; j++) {
        const again = await scaleOnce(pool);
        warmJobs.push(again.ms);
        if (!again.ok) {
          failures.push(`run ${run + 1}: a wrong answer on job ${j + 2}`);
        }
      }
    } catch (error) {
      failures.push(
        `run ${run + 1}: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      pool.destroy();
    }
  }
  return {
    version,
    pinned: STYLING_RUNTIME_VERSION,
    crossOriginIsolated: globalThis.crossOriginIsolated,
    column: COLUMN,
    sizes: {
      wasm,
      jobs,
      total: { raw: wasm.raw + jobs.raw, gzip: wasm.gzip + jobs.gzip },
    },
    start: {
      runs: starts.length,
      firstMs: starts[0] ?? null,
      medianMs: median(starts.slice(1)),
      allMs: starts,
    },
    job: { runs: warmJobs.length, medianMs: median(warmJobs) },
    failures,
  };
}

type Result = Awaited<ReturnType<typeof runStylingRuntime>>;

const kib = (n: number): string => `${(n / 1024).toFixed(1)} KiB`;
const ms = (n: number | null): string =>
  n === null ? "–" : `${n.toFixed(1)} ms`;

/** The summary table, built with DOM methods (no markup from data). */
function render(table: HTMLTableElement, result: Result): void {
  const rows: [string, string][] = [
    ["Version", `${result.version || "–"} (pinned ${result.pinned})`],
    [
      "WebAssembly module",
      `${kib(result.sizes.wasm.raw)}, ${kib(result.sizes.wasm.gzip)} gzip`,
    ],
    [
      "Job types' module",
      `${kib(result.sizes.jobs.raw)}, ${kib(result.sizes.jobs.gzip)} gzip`,
    ],
    ["Start, first run", ms(result.start.firstMs)],
    [
      `Start, median of the next ${Math.max(0, result.start.runs - 1)}`,
      ms(result.start.medianMs),
    ],
    [
      `A job once loaded, median of ${result.job.runs}`,
      ms(result.job.medianMs),
    ],
    [
      "Problems",
      result.failures.length === 0 ? "none" : result.failures.join("; "),
    ],
  ];
  const body = document.createElement("tbody");
  for (const [label, value] of rows) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = label;
    const td = document.createElement("td");
    td.textContent = value;
    tr.append(th, td);
    body.append(tr);
  }
  table.replaceChildren(body);
}

export const harness: Harness = {
  mount(root) {
    const title = document.createElement("h1");
    title.textContent = "The styling runtime's WebAssembly package";
    const note = document.createElement("p");
    note.textContent = `Its size as the page fetches it, and its start on the engine's content worker: from the first job's submit to its answer, with the job types' module loaded and the WebAssembly fetched and instantiated, over ${RUNS} new workers. Then the same job once loaded. A job scales a column of ${COLUMN.toLocaleString("en-US")} single-precision values, transferred in and out.`;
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
        const result = await runStylingRuntime(status);
        render(table, result);
        status(result.failures.length === 0 ? "Done." : "Done, with problems.");
        return result;
      },
    };
  },
};
