// CS-1437's instrument: a large tileset JSON's decode by cesium-runtime's 3D
// Tiles decoder, as the engine runs it, in the Lab (`dyno lab
// tilesetDecode`, `dyno measure start lab tilesetDecode --commit <rev>`).
// It answers what the runtime's build costs a large tileset (an A/B of the
// tiles crate's opt-level, run at each commit), against the page's own
// JSON.parse of the same text:
//
// - the JSON: the large-tileset scene's external tileset (largeTileset.ts),
//   349,525 tiles from a seed, about 36 MiB; no download, no token;
// - decode: on the engine's content worker, from the job's submit to its
//   table back in the page (the JSON transferred in, the table out). Each
//   run uses a new pool: its first decode also loads the job types and the
//   WebAssembly module, so it is reported apart; the next decodes on that
//   worker are the decode's time;
// - the reference: JSON.parse of the same bytes after a TextDecoder, on the
//   page, and the engine's read of the table (readTileTable);
// - size: the WebAssembly module as the page fetches it, raw and gzip.
//
// Every table is read and its tile count checked.
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import { stylingRuntimeModules } from "../packages/core/src/io/stylingRuntime.ts";
import { decodeTilesetJson } from "../packages/core/src/io/tilesetDecode.ts";
import { readTileTable } from "../packages/core/src/streaming/tileTable.ts";
import { makeLargeTileset } from "./suite/largeTileset.ts";
import type { Harness } from "../lab/harness.ts";

const RUNS = 7;
const DECODES_PER_RUN = 3;
const PARSES = 7;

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

async function sizeOf(
  url: string | URL,
): Promise<{ raw: number; gzip: number }> {
  const bytes = await (await fetch(url, { cache: "no-store" })).arrayBuffer();
  const gzipped = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const gzip = (await new Response(gzipped).arrayBuffer()).byteLength;
  return { raw: bytes.byteLength, gzip };
}

/** One decode on `pool`: its time, and whether the table holds every tile. */
async function decodeOnce(
  pool: WorkerPool,
  json: Uint8Array,
  tiles: number,
): Promise<{ ms: number; ok: boolean }> {
  const buffer = json.slice().buffer;
  const t0 = performance.now();
  const table = await decodeTilesetJson(pool, buffer, { apply: (t) => t })
    .promise;
  const ms = performance.now() - t0;
  return { ms, ok: readTileTable(table).tiles === tiles };
}

async function runTilesetDecode(status: (text: string) => void) {
  status("Making the tileset JSON…");
  const made = makeLargeTileset();
  const json = made.external((id) => `c/${id}.glb`);
  const wasm = await sizeOf(stylingRuntimeModules().wasm);
  const first: number[] = [];
  const decodes: number[] = [];
  const failures: string[] = [];
  for (let run = 0; run < RUNS; run++) {
    status(`Decode run ${run + 1} of ${RUNS}…`);
    const pool = new WorkerPool(1);
    try {
      pool.warm();
      const once = await decodeOnce(pool, json, made.tiles);
      first.push(once.ms);
      if (!once.ok) {
        failures.push(`run ${run + 1}: the first table's tile count is wrong`);
      }
      for (let d = 0; d < DECODES_PER_RUN; d++) {
        const again = await decodeOnce(pool, json, made.tiles);
        decodes.push(again.ms);
        if (!again.ok) {
          failures.push(`run ${run + 1}: table ${d + 2}'s tile count is wrong`);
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
  status("JSON.parse on the page…");
  const parses: number[] = [];
  const decoder = new TextDecoder();
  for (let i = 0; i < PARSES; i++) {
    const t0 = performance.now();
    JSON.parse(decoder.decode(json));
    parses.push(performance.now() - t0);
  }
  status("Reading a table on the page…");
  const reads: number[] = [];
  const pool = new WorkerPool(1);
  try {
    const table = await decodeTilesetJson(pool, json.slice().buffer, {
      apply: (t) => t,
    }).promise;
    for (let i = 0; i < PARSES; i++) {
      const t0 = performance.now();
      readTileTable(table);
      reads.push(performance.now() - t0);
    }
  } finally {
    pool.destroy();
  }
  return {
    tiles: made.tiles,
    jsonBytes: json.byteLength,
    wasm,
    decode: {
      firstMs: median(first),
      medianMs: median(decodes),
      firstAllMs: first,
      allMs: decodes,
    },
    jsonParseMs: median(parses),
    readTableMs: median(reads),
    failures,
  };
}

type Result = Awaited<ReturnType<typeof runTilesetDecode>>;

const mib = (n: number): string => `${(n / 1048576).toFixed(1)} MiB`;
const kib = (n: number): string => `${(n / 1024).toFixed(1)} KiB`;
const ms = (n: number | null): string =>
  n === null ? "–" : `${n.toFixed(1)} ms`;

/** The summary table, built with DOM methods (no markup from data). */
function render(table: HTMLTableElement, result: Result): void {
  const rows: [string, string][] = [
    [
      "Tileset JSON",
      `${result.tiles.toLocaleString("en-US")} tiles, ${mib(result.jsonBytes)}`,
    ],
    [
      "WebAssembly module",
      `${kib(result.wasm.raw)}, ${kib(result.wasm.gzip)} gzip`,
    ],
    ["Decode on a new worker, median", ms(result.decode.firstMs)],
    ["Decode, median of the next ones", ms(result.decode.medianMs)],
    ["JSON.parse on the page, median", ms(result.jsonParseMs)],
    ["The table read on the page, median", ms(result.readTableMs)],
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
    title.textContent = "A large tileset's decode";
    const note = document.createElement("p");
    note.textContent = `The large-tileset scene's external tileset JSON, decoded by cesium-runtime's 3D Tiles decoder on the engine's content worker, from the job's submit to its table back on the page, over ${RUNS} new workers; and the page's own JSON.parse of the same text.`;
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
        const result = await runTilesetDecode(status);
        render(table, result);
        status(result.failures.length === 0 ? "Done." : "Done, with problems.");
        return result;
      },
    };
  },
};
