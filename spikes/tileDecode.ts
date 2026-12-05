// CS-1794's Lab page (`dyno lab tileDecode`, served by
// spikes/tile-decode/serve.mjs): recorded MVT tiles and a large GeoJSON file
// decoded three ways, with decode time, memory and records built for each.
// A decision tool for CS-1787: is the decoded tile, read in place, the
// fastest way in?
//
//   1. In place: the reader (Rust in WebAssembly) decodes into a decoded
//      tile in its memory, and the page reads it as typed-array views.
//   1′. In place, then copied out: the same, with each buffer copied into
//      JavaScript's memory, as a worker must before transferring it when the
//      module's memory isn't shared (cesium-runtime's job types share none).
//   2. glb round trip: the reader's tile packed as a glb, then 2.0's own glTF
//      parse (parseGltf), as content takes a tile today.
//   3. TypeScript decoder: MVT's protobuf or GeoJSON's JSON.parse, into the
//      same decoded tile, with JavaScript strings for string columns.
//
// Each way runs on the main thread, one after another, in a rotating order
// per repetition, after a forced garbage collection that isn't timed. The
// inputs are in memory before timing starts: nothing is fetched while timed.
import "../lab/harness.css";
import type { Harness } from "../lab/harness.ts";
import {
  MODE_POINTS,
  Reader,
  type DecodedTile,
  type TileAddress,
} from "./tile-decode/decoded.ts";
import { decodeGeojson, decodeMvt } from "./tile-decode/tsDecoder.ts";
import {
  fromAsset,
  parseGlb,
  propertyValuesBuilt,
} from "./tile-decode/roundTrip.ts";
import { compareTiles } from "./tile-decode/compare.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";

/** Timed repetitions after the warm-up ones, per input set. */
const REPS = { mvt: 15, geojson: 7 };
const WARMUP = { mvt: 3, geojson: 2 };

const TEMPLATE = `
<h1>Decoded tiles: read in place, a glb round trip, or a TypeScript decoder?</h1>
<p>
  The decision (CS-1794, for CS-1787): every viewer takes cesium-runtime's decoded tile,
  a glTF-shaped tile in buffers. Is reading it in place the fastest way in, against packing
  it as a glb for 2.0's glTF parse, or decoding the source in TypeScript? Inputs: 22 recorded
  MVT tiles (OpenStreetMap data through OpenFreeMap, ODbL) and Natural Earth's admin-1
  states and provinces as one GeoJSON file (public domain), from the spike's store.
</p>
<div class="status">Run to measure on this machine.</div>
<h2>Same tiles three ways</h2>
<p data-id="check-note"></p>
<table data-id="check"></table>
<h2>Decode time, memory and records built</h2>
<p data-id="ways-note"></p>
<table data-id="ways"></table>`;

interface Manifest {
  mvt: Array<{ file: string } & TileAddress>;
  geojson: string[];
}

interface Input {
  name: string;
  bytes: Uint8Array;
  at?: TileAddress;
}

/** One way's output for a set, and how to let it go. */
interface Output {
  tiles: DecodedTile[];
  /** Property values the way built as JavaScript values. */
  jsValues: number;
  /** Typed arrays it allocated in JavaScript's memory (views excluded). */
  ownedBytes: number;
  /** Bytes its tiles hold in the reader's memory, read in place. */
  moduleBytes: number;
  /** What it built, counted as each tile came (views can detach later). */
  built: Counts;
  release(): void;
}

type Way = (reader: Reader, inputs: Input[]) => Promise<Output>;

function tileBytes(tile: DecodedTile): number {
  let n = 24;
  for (const l of tile.layers) {
    for (const c of l.columns) {
      n +=
        c.kind === "f64"
          ? c.values.byteLength
          : (c.offsets?.byteLength ?? 0) + (c.bytes?.byteLength ?? 0);
    }
  }
  for (const p of tile.primitives) {
    n +=
      p.positions.byteLength + p.indices.byteLength + p.featureIds.byteLength;
  }
  return n;
}

function stringValues(tile: DecodedTile): number {
  let n = 0;
  for (const l of tile.layers) {
    for (const c of l.columns) {
      if (c.kind === "string" && c.strings) {
        n += c.strings.length;
      }
    }
  }
  return n;
}

/** The decoded tile with every buffer copied out of the module. */
function copied(tile: DecodedTile): DecodedTile {
  return {
    origin: tile.origin,
    layers: tile.layers.map((l) => ({
      ...l,
      columns: l.columns.map((c) =>
        c.kind === "f64"
          ? { ...c, values: c.values.slice() }
          : { ...c, offsets: c.offsets!.slice(), bytes: c.bytes!.slice() },
      ),
    })),
    primitives: tile.primitives.map((p) => ({
      ...p,
      positions: p.positions.slice(),
      indices: p.indices.slice(),
      featureIds: p.featureIds.slice(),
    })),
  };
}

const WAYS: Record<string, Way> = {
  inPlace: async (reader, inputs) => {
    const handles: number[] = [];
    const tiles: DecodedTile[] = [];
    let moduleBytes = 0;
    let built = records([]);
    for (const input of inputs) {
      const h = reader.decode(input.bytes, input.at);
      handles.push(h);
      const tile = reader.view(h);
      moduleBytes += tileBytes(tile);
      built = addCounts(built, records([tile]));
      tiles.push(tile);
    }
    return {
      tiles,
      jsValues: 0,
      ownedBytes: 0,
      moduleBytes,
      built,
      release: () => handles.forEach((h) => reader.drop(h)),
    };
  },
  inPlaceCopied: async (reader, inputs) => {
    const tiles: DecodedTile[] = [];
    let ownedBytes = 0;
    for (const input of inputs) {
      const h = reader.decode(input.bytes, input.at);
      const tile = copied(reader.view(h));
      reader.drop(h);
      ownedBytes += tileBytes(tile);
      tiles.push(tile);
    }
    return {
      tiles,
      jsValues: 0,
      ownedBytes,
      moduleBytes: 0,
      built: records(tiles),
      release: () => {},
    };
  },
  glbRoundTrip: async (reader, inputs) => {
    const assets: GltfAsset[] = [];
    for (const input of inputs) {
      const h = reader.decode(input.bytes, input.at);
      const glb = reader.glb(h);
      reader.drop(h);
      assets.push(await parseGlb(glb));
    }
    const tiles = assets.map(fromAsset);
    return {
      tiles,
      jsValues: assets.reduce((n, a) => n + propertyValuesBuilt(a), 0),
      ownedBytes: tiles.reduce((n, t) => n + tileBytes(t), 0),
      moduleBytes: 0,
      built: records(tiles),
      release: () => {},
    };
  },
  typescript: async (_reader, inputs) => {
    const tiles = inputs.map((input) =>
      input.at ? decodeMvt(input.bytes, input.at) : decodeGeojson(input.bytes),
    );
    return {
      tiles,
      jsValues: tiles.reduce((n, t) => n + stringValues(t), 0),
      ownedBytes: tiles.reduce((n, t) => n + tileBytes(t), 0),
      moduleBytes: 0,
      built: records(tiles),
      release: () => {},
    };
  },
};

/** What the glb round trip's timing covers: decoding, packing and 2.0's parse. */
const WAY_NAMES = Object.keys(WAYS);

type Counts = ReturnType<typeof records>;

function addCounts(a: Counts, b: Counts): Counts {
  return {
    tiles: a.tiles + b.tiles,
    features: a.features + b.features,
    columns: a.columns + b.columns,
    primitives: a.primitives + b.primitives,
    vertices: a.vertices + b.vertices,
    indices: a.indices + b.indices,
  };
}

function records(tiles: DecodedTile[]) {
  let features = 0;
  let vertices = 0;
  let indices = 0;
  let primitives = 0;
  let columns = 0;
  for (const t of tiles) {
    for (const l of t.layers) {
      features += l.featureCount;
      columns += l.columns.length;
    }
    for (const p of t.primitives) {
      primitives++;
      vertices += p.positions.length / 3;
      indices += p.indices.length;
    }
  }
  return {
    tiles: tiles.length,
    features,
    columns,
    primitives,
    vertices,
    indices,
  };
}

const gc = () => (globalThis as { gc?: () => void }).gc?.();
const heap = (): number | undefined =>
  (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
    ?.usedJSHeapSize;

function summary(samples: number[]) {
  const s = [...samples].sort((a, b) => a - b);
  const at = (q: number) =>
    s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
  return {
    reps: s.length,
    min: s[0]!,
    median: at(0.5),
    p10: at(0.1),
    p90: at(0.9),
  };
}

async function measureSet(
  module: WebAssembly.Module,
  inputs: Input[],
  reps: number,
  warmup: number,
  status: (text: string) => void,
) {
  // Memory: each way once, on a fresh module instance, from a collected heap.
  const memory: Record<string, unknown> = {};
  const built: Record<string, unknown> = {};
  for (const name of WAY_NAMES) {
    const reader = await Reader.load(module);
    gc();
    const heapBefore = heap();
    const moduleBefore = reader.memoryBytes;
    const out = await WAYS[name]!(reader, inputs);
    const heapAfter = heap();
    gc();
    const heapRetained = heap();
    memory[name] = {
      jsHeapAfterDecode:
        heapAfter !== undefined && heapBefore !== undefined
          ? heapAfter - heapBefore
          : null,
      jsHeapRetained:
        heapRetained !== undefined && heapBefore !== undefined
          ? heapRetained - heapBefore
          : null,
      moduleGrowth: reader.memoryBytes - moduleBefore,
      moduleBytesHeld: out.moduleBytes,
      jsOwnedBytes: out.ownedBytes,
    };
    built[name] = { ...out.built, jsPropertyValues: out.jsValues };
    out.release();
  }
  // Time: rotating order, warm-up repetitions first.
  const reader = await Reader.load(module);
  const samples: Record<string, number[]> = Object.fromEntries(
    WAY_NAMES.map((n) => [n, []]),
  );
  for (let r = 0; r < warmup + reps; r++) {
    status(
      `${inputs.length > 1 ? "MVT tiles" : "GeoJSON"}: repetition ${r + 1} of ${warmup + reps}`,
    );
    for (let w = 0; w < WAY_NAMES.length; w++) {
      const name = WAY_NAMES[(w + r) % WAY_NAMES.length]!;
      gc();
      const t0 = performance.now();
      const out = await WAYS[name]!(reader, inputs);
      const ms = performance.now() - t0;
      out.release();
      if (r >= warmup) {
        samples[name]!.push(ms);
      }
    }
    // Let the page breathe between repetitions.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const time = Object.fromEntries(
    WAY_NAMES.map((n) => [n, summary(samples[n]!)]),
  );
  const fastest = WAY_NAMES.reduce((a, b) =>
    time[a]!.median <= time[b]!.median ? a : b,
  );
  const ratios = Object.fromEntries(
    WAY_NAMES.map((n) => [n, time[n]!.median / time.inPlace!.median]),
  );
  return {
    decodeMs: time,
    memory,
    records: built,
    fastest,
    ratioToInPlace: ratios,
  };
}

async function check(reader: Reader, inputs: Input[]) {
  let glbSame = 0;
  let tsSame = 0;
  let retriangulated = 0;
  let triangleCountDifference = 0;
  let areaDifference = 0;
  let featuresWithAreaDifference = 0;
  const differences: string[] = [];
  const missing: Record<string, number> = {};
  const warnings = new Set<string>();
  for (const input of inputs) {
    const h = reader.decode(input.bytes, input.at);
    const asset = await parseGlb(reader.glb(h));
    // Read in place after packing: packing allocates, and a grown memory
    // detaches views taken before it.
    const reference = reader.view(h);
    for (const w of asset.warnings) {
      warnings.add(w.replace(/\d+/g, "#"));
    }
    const round = compareTiles(reference, fromAsset(asset), {
      names: false,
      skip: (p) => p.mode === MODE_POINTS,
    });
    const ts = compareTiles(
      reference,
      input.at ? decodeMvt(input.bytes, input.at) : decodeGeojson(input.bytes),
    );
    reader.drop(h);
    glbSame += round.same ? 1 : 0;
    tsSame += ts.same ? 1 : 0;
    retriangulated += ts.retriangulated;
    triangleCountDifference = Math.max(
      triangleCountDifference,
      ts.triangleCountDifference,
    );
    areaDifference = Math.max(areaDifference, ts.areaDifference);
    featuresWithAreaDifference += ts.featuresWithAreaDifference;
    for (const [mode, n] of Object.entries(round.missing)) {
      missing[mode] = (missing[mode] ?? 0) + n;
    }
    for (const d of [
      ...round.differences.map((x) => `glb: ${x}`),
      ...ts.differences.map((x) => `ts: ${x}`),
    ]) {
      if (differences.length < 20) {
        differences.push(`${input.name}: ${d}`);
      }
    }
  }
  return {
    inputs: inputs.length,
    glbRoundTripSame: glbSame,
    typescriptSame: tsSame,
    typescriptRetriangulatedPrimitives: retriangulated,
    typescriptTriangleCountDifference: triangleCountDifference,
    typescriptAreaDifference: areaDifference,
    typescriptFeaturesWithAreaDifference: featuresWithAreaDifference,
    glbMissingPrimitives: missing,
    parseWarnings: [...warnings],
    differences,
  };
}

async function load(): Promise<{
  module: WebAssembly.Module;
  mvt: Input[];
  geojson: Input[];
}> {
  const get = async (url: string) => {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`${url}: ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  };
  const manifest = (await (
    await fetch("/tile-decode/manifest.json", { cache: "no-store" })
  ).json()) as Manifest;
  const module = await WebAssembly.compile(
    (await get("/tile-decode/build/reader.wasm")) as Uint8Array<ArrayBuffer>,
  );
  const mvt: Input[] = [];
  for (const t of manifest.mvt) {
    mvt.push({
      name: t.file,
      bytes: await get(`/tile-decode/data/mvt/${t.file}`),
      at: { z: t.z, x: t.x, y: t.y },
    });
  }
  const geojson: Input[] = [];
  for (const file of manifest.geojson) {
    geojson.push({ name: file, bytes: await get(`/tile-decode/data/${file}`) });
  }
  return { module, mvt, geojson };
}

let root: HTMLElement;

function setStatus(text: string): void {
  const status = root.querySelector<HTMLElement>(".status");
  if (status) {
    status.textContent = text;
  }
}

function fill(id: string, rows: string[][]): void {
  const table = root.querySelector<HTMLTableElement>(`[data-id="${id}"]`)!;
  table.replaceChildren();
  rows.forEach((row, r) => {
    const tr = table.insertRow();
    for (const cell of row) {
      const td = document.createElement(r === 0 ? "th" : "td");
      td.textContent = cell;
      tr.append(td);
    }
  });
}

const fmt = (n: number, digits = 1) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits });

export async function runTileDecode(): Promise<unknown> {
  setStatus("Loading the inputs and the reader…");
  const { module, mvt, geojson } = await load();
  const reader = await Reader.load(module);
  setStatus("Comparing the three ways…");
  const checks = {
    mvt: await check(reader, mvt),
    geojson: await check(reader, geojson),
  };
  fill("check", [
    [
      "Inputs",
      "glb round trip: same",
      "TypeScript: same",
      "Retriangulated",
      "Not in 2.0's parse",
    ],
    ...(["mvt", "geojson"] as const).map((k) => [
      `${k === "mvt" ? "MVT tiles" : "GeoJSON"} (${checks[k].inputs})`,
      String(checks[k].glbRoundTripSame),
      String(checks[k].typescriptSame),
      String(checks[k].typescriptRetriangulatedPrimitives),
      Object.entries(checks[k].glbMissingPrimitives)
        .map(([m, n]) => `${n} ${m}`)
        .join(", ") || "none",
    ]),
  ]);
  root.querySelector('[data-id="check-note"]')!.textContent =
    "Geometry compared as drawn (each index's vertex and feature ID), property values by feature. " +
    "Retriangulated: the TypeScript decoder's earcut 3.0.2 made other triangles than the reader's earcut crate, with the same vertices, triangle count and area per feature. " +
    "2.0's parse doesn't read points yet, so the glb round trip has none.";
  const sets = {
    mvt: await measureSet(module, mvt, REPS.mvt, WARMUP.mvt, setStatus),
    geojson: await measureSet(
      module,
      geojson,
      REPS.geojson,
      WARMUP.geojson,
      setStatus,
    ),
  };
  const rows: string[][] = [
    [
      "Inputs",
      "Way",
      "Decode, ms (median)",
      "× in place",
      "Retained JS heap, MB",
      "Module growth, MB",
      "Vertices",
      "JS property values",
    ],
  ];
  for (const k of ["mvt", "geojson"] as const) {
    const s = sets[k];
    for (const w of WAY_NAMES) {
      const m = s.memory[w] as {
        jsHeapRetained: number | null;
        moduleGrowth: number;
      };
      const b = s.records[w] as { vertices: number; jsPropertyValues: number };
      rows.push([
        k === "mvt" ? "MVT tiles" : "GeoJSON",
        w,
        fmt(s.decodeMs[w]!.median),
        fmt(s.ratioToInPlace[w]!, 2),
        m.jsHeapRetained === null ? "n/a" : fmt(m.jsHeapRetained / 1e6),
        fmt(m.moduleGrowth / 1e6),
        fmt(b.vertices, 0),
        fmt(b.jsPropertyValues, 0),
      ]);
    }
  }
  fill("ways", rows);
  root.querySelector('[data-id="ways-note"]')!.textContent =
    `Medians of ${REPS.mvt} (MVT, the 22 tiles as one set) and ${REPS.geojson} (GeoJSON) timed repetitions after warm-up. ` +
    "Retained JS heap: performance.memory after a forced collection, with the way's output still held (bucketed by the browser). " +
    "Module growth: the reader's memory's high-water mark on a fresh instance.";
  setStatus("Done.");
  return {
    inputs: {
      mvt: {
        tiles: mvt.length,
        bytes: mvt.reduce((n, i) => n + i.bytes.byteLength, 0),
      },
      geojson: {
        files: geojson.length,
        bytes: geojson.reduce((n, i) => n + i.bytes.byteLength, 0),
      },
    },
    settings: {
      reps: REPS,
      warmup: WARMUP,
      heapApi: heap() !== undefined,
      gc: typeof (globalThis as { gc?: unknown }).gc === "function",
    },
    check: checks,
    sets,
  };
}

export const harness: Harness = {
  mount(element) {
    root = element;
    root.innerHTML = TEMPLATE;
    return { run: runTileDecode };
  },
};
