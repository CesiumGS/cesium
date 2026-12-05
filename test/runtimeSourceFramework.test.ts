// cesium-runtime's source framework and its decoded tile (CS-1795), from
// TypeScript: a host drives a source through open, feed, tile and decode,
// fetching every byte itself; the decoded tile reads back field for field
// in place, as typed arrays over the WebAssembly module's memory with no
// copy; its address holds until the result is released, across memory
// growth; and the same four job types run on worker threads, where the tile
// is copied out once and transferred. The source is the runtime's test
// archive (cesium-runtime/crates/source/src/test_archive.rs), written here.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker as NodeWorker } from "node:worker_threads";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import { Ellipsoid, fromDegrees } from "../packages/core/src/math/ellipsoid.ts";

type TileModule =
  typeof import("../cesium-runtime/wasm/cesium_runtime_tile.js");
type JobsModule =
  typeof import("../cesium-runtime/wasm/cesium_runtime_jobs.js");
type DecodedTile = ReturnType<TileModule["readDecodedTile"]>;

/** Resolves the package as @cesium/core does: by its name, never a path into cesium-runtime/. */
const fromCore = createRequire(
  new URL("../packages/core/package.json", import.meta.url),
);
const JOBS = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_jobs.js");
const TILE = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_tile.js");
const WASM_BYTES = readFileSync(
  fromCore.resolve("@cesium/runtime-wasm/cesium_runtime.wasm"),
);
const WASM_DATA_URL = `data:application/wasm;base64,${WASM_BYTES.toString("base64")}`;
// The decoder host the styling runtime's test uses: a host fetch per job.
const THREAD = new URL("./fixtures/sources/runtimeThread.mjs", import.meta.url);

const KIND = "cesium-runtime:test-archive";

let tiles: TileModule;
let jobs: JobsModule;
beforeAll(async () => {
  tiles = (await import(pathToFileURL(TILE).href)) as TileModule;
  jobs = (await import(pathToFileURL(JOBS).href)) as JobsModule;
});

// --- The test archive, written as the runtime reads it ---------------------

type Value = number | bigint | boolean | string | undefined;
interface Feature {
  readonly values: readonly Value[];
  readonly parts: readonly (readonly [number, number, number])[][];
}
interface Layer {
  readonly name: string;
  readonly geometry: 1 | 2 | 3; // points, lines, triangles
  readonly properties: readonly (readonly [string, 1 | 2 | 3 | 4])[]; // f64, i64, bool, string
  readonly features: readonly Feature[];
}
interface Key {
  readonly level: number;
  readonly x: number;
  readonly y: number;
}

class Bytes {
  private readonly out: number[] = [];
  u8(v: number): void {
    this.out.push(v & 0xff);
  }
  u32(v: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    this.out.push(...b);
  }
  u64(v: number | bigint): void {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(v), true);
    this.out.push(...b);
  }
  i64(v: bigint): void {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigInt64(0, v, true);
    this.out.push(...b);
  }
  f64(v: number): void {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, v, true);
    this.out.push(...b);
  }
  str(s: string): void {
    const b = new TextEncoder().encode(s);
    this.u32(b.length);
    this.out.push(...b);
  }
  raw(b: Uint8Array): void {
    this.out.push(...b);
  }
  bytes(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

function tileBytes(layers: readonly Layer[]): Uint8Array {
  const w = new Bytes();
  w.u32(layers.length);
  for (const layer of layers) {
    w.str(layer.name);
    w.u8(layer.geometry);
    w.u32(layer.properties.length);
    for (const [name, kind] of layer.properties) {
      w.str(name);
      w.u8(kind);
    }
    w.u32(layer.features.length);
    for (const feature of layer.features) {
      layer.properties.forEach(([, kind], q) => {
        const value = feature.values[q];
        w.u8(value === undefined ? 0 : 1);
        if (value === undefined) {
          return;
        }
        if (kind === 1) {
          w.f64(value as number);
        } else if (kind === 2) {
          w.i64(value as bigint);
        } else if (kind === 3) {
          w.u8(value ? 1 : 0);
        } else {
          w.str(value as string);
        }
      });
      w.u32(feature.parts.length);
      for (const part of feature.parts) {
        w.u32(part.length);
        for (const vertex of part) {
          vertex.forEach((c) => w.f64(c));
        }
      }
    }
  }
  return w.bytes();
}

function archive(entries: readonly (readonly [Key, Uint8Array])[]): Uint8Array {
  const body = new Bytes();
  const directory = new Bytes();
  let at = 32;
  for (const [key, bytes] of entries) {
    directory.u32(key.level);
    directory.u32(key.x);
    directory.u32(key.y);
    directory.u32(0);
    directory.u64(at);
    directory.u64(bytes.length);
    body.raw(bytes);
    at += bytes.length;
  }
  const w = new Bytes();
  w.raw(new TextEncoder().encode("CRTA"));
  w.u32(1);
  w.u32(entries.length);
  w.u32(0);
  w.u64(at);
  w.u64(entries.length * 32);
  w.raw(body.bytes());
  w.raw(directory.bytes());
  return w.bytes();
}

const LAYERS: readonly Layer[] = [
  {
    name: "roads",
    geometry: 2,
    properties: [
      ["name", 4],
      ["lanes", 2],
      ["width", 1],
      ["lit", 3],
    ],
    features: [
      {
        values: ["Main Street", 4n, 12.5, true],
        parts: [
          [
            [-75.6, 40.04, 10],
            [-75.59, 40.041, 11],
            [-75.58, 40.042, 12],
          ],
          [
            [-75.61, 40.03, 0],
            [-75.6, 40.03, 0],
          ],
        ],
      },
      {
        values: [undefined, -(2n ** 62n), undefined, false],
        parts: [
          [
            [-75.55, 40.01, 0],
            [-75.54, 40.02, 5.5],
          ],
        ],
      },
    ],
  },
  {
    name: "wells",
    geometry: 1,
    properties: [["depth", 1]],
    features: [
      { values: [-120.25], parts: [[[-75.5, 40.0, 3]]] },
      {
        values: [Number.MAX_VALUE],
        parts: [
          [
            [-75.49, 40.001, 4],
            [-75.48, 40.002, 4.5],
          ],
        ],
      },
    ],
  },
  {
    name: "lots",
    geometry: 3,
    properties: [],
    features: [
      {
        values: [],
        parts: [
          [
            [-75.5, 40.0, 0],
            [-75.49, 40.0, 0],
            [-75.49, 40.01, 0],
          ],
        ],
      },
    ],
  },
];

/** The level-7 tile that holds the sample (180/128 degrees a side). */
const KEY: Key = { level: 7, x: 74, y: 35 };
const ARCHIVE = archive([[KEY, tileBytes(LAYERS)]]);

/** The host's fetch: a need's bytes from the archive in memory. */
function fetchNeed(need: {
  kind: string;
  start?: number;
  length?: number;
}): Uint8Array {
  expect(need.kind).toBe("range");
  return ARCHIVE.slice(need.start!, need.start! + need.length!);
}

// --- The module, called in place --------------------------------------------

interface Exports {
  readonly memory: WebAssembly.Memory;
  cesium_runtime_alloc(bytes: number): number;
  cesium_runtime_free(ptr: number, bytes: number): void;
  cesium_runtime_source_open(...args: number[]): number;
  cesium_runtime_source_feed(...args: number[]): number;
  cesium_runtime_source_tile(...args: number[]): number;
  cesium_runtime_source_decode(...args: number[]): number;
  cesium_runtime_result_status(result: number): number;
  cesium_runtime_result_data(result: number): number;
  cesium_runtime_result_bytes(result: number): number;
  cesium_runtime_result_release(result: number): void;
}

async function instantiate(): Promise<Exports> {
  const { instance } = await WebAssembly.instantiate(WASM_BYTES, {});
  return instance.exports as unknown as Exports;
}

/** Copies `input` into the module; [address, length]. */
function put(m: Exports, input: Uint8Array): [number, number] {
  if (input.length === 0) {
    return [0, 0];
  }
  const ptr = m.cesium_runtime_alloc(input.length) >>> 0;
  new Uint8Array(m.memory.buffer, ptr, input.length).set(input);
  return [ptr, input.length];
}

/** A result's payload, read without copying: its address and length. */
function payload(
  m: Exports,
  result: number,
): { ptr: number; length: number; status: number } {
  return {
    status: m.cesium_runtime_result_status(result),
    ptr: m.cesium_runtime_result_data(result) >>> 0,
    length: m.cesium_runtime_result_bytes(result) >>> 0,
  };
}

/** A source step's needs and data, read from the module's memory (crates/source/src/step.rs). */
function step(m: Exports, result: number) {
  const { ptr, length, status } = payload(m, result);
  expect(status).toBe(0);
  const view = new DataView(m.memory.buffer, ptr, length);
  const what = view.getUint32(16, true);
  const count = view.getUint32(20, true);
  const stride = view.getUint32(24, true);
  const dataBytes = view.getUint32(28, true);
  const needs = [];
  for (let i = 0; i < count; i++) {
    const at = 32 + i * stride;
    needs.push({
      kind: view.getUint32(at, true) === 2 ? "range" : "other",
      start: Number(view.getBigUint64(at + 8, true)),
      length: Number(view.getBigUint64(at + 16, true)),
    });
  }
  const dataAt = ptr + 32 + count * stride;
  const data = new Uint8Array(
    m.memory.buffer.slice(dataAt, dataAt + dataBytes),
  );
  m.cesium_runtime_result_release(result);
  return { what, needs, data };
}

/** Opens the archive through the module, as a host does: the index. */
function openInPlace(m: Exports, kind: [number, number]): Uint8Array {
  let s = step(m, m.cesium_runtime_source_open(...kind, 0, 0));
  for (let fetches = 0; s.what === 0; fetches++) {
    expect(fetches).toBeLessThan(2);
    expect(s.needs).toHaveLength(1);
    const state = put(m, s.data);
    const bytes = put(m, fetchNeed(s.needs[0]!));
    s = step(m, m.cesium_runtime_source_feed(...kind, ...state, 0, ...bytes));
    m.cesium_runtime_free(...state);
    m.cesium_runtime_free(...bytes);
  }
  return s.data;
}

/** Decodes KEY in place: the result handle and its payload's address. */
function decodeInPlace(m: Exports) {
  const kind = put(m, new TextEncoder().encode(KIND));
  const index = put(m, openInPlace(m, kind));
  const needs = step(
    m,
    m.cesium_runtime_source_tile(...kind, ...index, KEY.level, KEY.x, KEY.y),
  ).needs;
  expect(needs).toHaveLength(1);
  const part = put(m, fetchNeed(needs[0]!));
  const pairs = m.cesium_runtime_alloc(8) >>> 0;
  new Uint32Array(m.memory.buffer, pairs, 2).set(part);
  const result = m.cesium_runtime_source_decode(
    ...kind,
    ...index,
    KEY.level,
    KEY.x,
    KEY.y,
    pairs,
    1,
  );
  for (const block of [kind, index, part]) {
    m.cesium_runtime_free(...block);
  }
  m.cesium_runtime_free(pairs, 8);
  return { result, ...payload(m, result) };
}

// --- What the tile must hold ------------------------------------------------

/** The tile's center at height 0, in Earth-fixed meters, from 2.0's own ellipsoid. */
function fixed(lon: number, lat: number, h: number): [number, number, number] {
  const out = new Float64Array(3);
  Ellipsoid.WGS84.cartographicToCartesian(fromDegrees(lon, lat, h), out);
  const [x = 0, y = 0, z = 0] = out;
  return [x, y, z];
}

const W = 180 / 2 ** KEY.level;
const CENTER = fixed(-180 + (KEY.x + 0.5) * W, 90 - (KEY.y + 0.5) * W, 0);

/** Checks `tile` against LAYERS, field for field; returns every typed array it read. */
function expectSample(tile: DecodedTile): ArrayBufferView[] {
  const views: ArrayBufferView[] = [tile.origin];
  expect(tile.version).toEqual({ major: 0, minor: 1 });
  expect(tile.sourceCrs).toBe(4979);
  // The origin is the runtime's (its math crate); 2.0's own math agrees to
  // well under a micrometer here (CS-1825's record bounds them).
  for (let c = 0; c < 3; c++) {
    expect(Math.abs(tile.origin[c]! - CENTER[c]!)).toBeLessThan(1e-6);
  }
  expect(tile.meshes).toHaveLength(LAYERS.length);
  expect(tile.propertyTables).toHaveLength(LAYERS.length);
  LAYERS.forEach((layer, l) => {
    const mesh = tile.meshes[l]!;
    expect(mesh.name).toBe(layer.name);
    expect(mesh.primitives).toHaveLength(1);
    const p = mesh.primitives[0]!;
    expect(p.mode).toBe(
      ["", "POINTS", "LINE_STRIP", "TRIANGLES"][layer.geometry],
    );
    expect(p.primitiveRestart).toBe(layer.geometry === 2);
    const position = p.attributes.POSITION!;
    const source = p.attributes._SOURCE_POSITION!;
    const ids = p.attributes._FEATURE_ID_0!;
    expect([position.componentType, position.components]).toEqual(["F32", 3]);
    expect([source.componentType, source.components]).toEqual(["F64", 3]);
    expect(ids.componentType).toBe("U32");
    views.push(position.data, source.data, ids.data);

    let v = 0;
    const indices: number[] = [];
    layer.features.forEach((feature, f) => {
      for (const part of feature.parts) {
        if (layer.geometry === 2 && v > 0) {
          indices.push(0xffffffff);
        }
        for (const vertex of part) {
          // The source column is the archive's float64 coordinates, exactly.
          expect([...source.data.subarray(3 * v, 3 * v + 3)]).toEqual(vertex);
          // The float32 position, from the origin, lands within a centimeter
          // of 2.0's own Earth-fixed position (float32 rounding at these
          // offsets is under 4 mm).
          const want = fixed(...vertex);
          for (let c = 0; c < 3; c++) {
            const got = tile.origin[c]! + (position.data[3 * v + c] as number);
            expect(Math.abs(got - want[c]!)).toBeLessThan(0.01);
          }
          expect(ids.data[v]).toBe(f);
          indices.push(v);
          v++;
        }
      }
    });
    expect(position.count).toBe(v);
    if (layer.geometry === 2) {
      expect([...(p.indices!.data as Uint32Array)]).toEqual(indices);
      views.push(p.indices!.data);
    } else {
      expect(p.indices).toBeUndefined();
    }

    expect(p.featureIds).toHaveLength(1);
    const set = p.featureIds[0]!;
    expect(set.featureCount).toBe(layer.features.length);
    expect(set.attribute).toBe(ids);
    expect(set.propertyTable).toBe(l);
    expect(set.nullFeatureId).toBeUndefined();

    const table = tile.propertyTables[l]!;
    expect(table.name).toBe(layer.name);
    expect(table.count).toBe(layer.features.length);
    expect(table.properties.map((q) => q.name)).toEqual(
      layer.properties.map(([n]) => n),
    );
    layer.properties.forEach(([, kind], q) => {
      const property = table.properties[q]!;
      views.push(property.values);
      if (property.stringOffsets) {
        views.push(property.stringOffsets);
      }
      if (property.validity) {
        views.push(property.validity);
      }
      expect(property.type).toBe(
        ["", "SCALAR", "SCALAR", "BOOLEAN", "STRING"][kind],
      );
      layer.features.forEach((feature, row) => {
        const value = feature.values[q];
        expect(tiles.hasValue(property, row)).toBe(value !== undefined);
        if (value === undefined) {
          return;
        }
        if (kind === 1) {
          expect(property.componentType).toBe("F64");
          expect(property.values[row]).toBe(value);
        } else if (kind === 2) {
          expect(property.componentType).toBe("I64");
          expect(property.values[row]).toBe(value);
        } else if (kind === 3) {
          expect(tiles.booleanAt(property, row)).toBe(value);
        } else {
          expect(tiles.stringAt(property, row)).toBe(value);
        }
      });
    });
  });
  return views;
}

describe("cesium-runtime's decoded tile, read in place", () => {
  it("reads a decoded tile back field for field from the module's memory, with no copy", async () => {
    const m = await instantiate();
    const { result, status, ptr, length } = decodeInPlace(m);
    expect(status).toBe(0);
    expect(ptr % 8).toBe(0);
    const tile = tiles.readDecodedTile(m.memory.buffer, ptr, length);
    expect(tile.byteLength).toBe(length);
    const views = expectSample(tile);
    // Every array is a view over the module's memory, inside the payload.
    for (const view of views) {
      expect(view.buffer).toBe(m.memory.buffer);
      expect(view.byteOffset).toBeGreaterThanOrEqual(ptr);
      expect(view.byteOffset + view.byteLength).toBeLessThanOrEqual(
        ptr + length,
      );
    }
    m.cesium_runtime_result_release(result);
  });

  it("keeps the payload at its address until release: views made again after the memory grows read the same", async () => {
    const m = await instantiate();
    const { result, ptr, length } = decodeInPlace(m);
    const before = new Uint8Array(m.memory.buffer, ptr, length).slice();
    const first = tiles.readDecodedTile(m.memory.buffer, ptr, length);
    const position = first.meshes[0]!.primitives[0]!.attributes.POSITION!.data;
    expect(position.length).toBeGreaterThan(0);

    // An allocation that grows the memory detaches every view over it ...
    const pages = m.memory.buffer.byteLength;
    const block = m.cesium_runtime_alloc(64 << 20) >>> 0;
    expect(block).not.toBe(0);
    expect(m.memory.buffer.byteLength).toBeGreaterThan(pages);
    expect(position.length).toBe(0);
    // ... and the payload is where it was, unchanged: the same address reads again.
    expect(m.cesium_runtime_result_data(result) >>> 0).toBe(ptr);
    expect(new Uint8Array(m.memory.buffer, ptr, length)).toEqual(before);
    expectSample(tiles.readDecodedTile(m.memory.buffer, ptr, length));
    m.cesium_runtime_free(block, 64 << 20);
    m.cesium_runtime_result_release(result);
  });

  it("refuses a forged or damaged payload with a RangeError, and throws nothing else", async () => {
    const m = await instantiate();
    const { result, ptr, length } = decodeInPlace(m);
    const good = new Uint8Array(m.memory.buffer, ptr, length).slice();
    m.cesium_runtime_result_release(result);
    expect(() => tiles.readDecodedTile(good.buffer)).not.toThrow();
    expect(() => tiles.readDecodedTile(good.buffer, 4)).toThrow(RangeError);
    expect(() => tiles.readDecodedTile(good.buffer, 0, 100)).toThrow(
      RangeError,
    );
    const major = good.slice();
    major[4] = 1;
    expect(() => tiles.readDecodedTile(major.buffer)).toThrow(/version 1\.1/);
    // A semantic named `__proto__` is a key, not the object's prototype.
    const proto = good.slice();
    const pv = new DataView(proto.buffer);
    const table = (t: number) => ({
      offset: pv.getUint32(48 + 12 * t, true),
      count: pv.getUint32(52 + 12 * t, true),
      stride: pv.getUint32(56 + 12 * t, true),
    });
    const strings = table(0);
    const attributes = table(4);
    expect(strings.count).toBeGreaterThanOrEqual(9);
    proto.set(new TextEncoder().encode("__proto__"), strings.offset);
    pv.setUint32(attributes.offset, 0, true);
    pv.setUint32(attributes.offset + 4, 9, true);
    const named = tiles.readDecodedTile(proto.buffer);
    const first = named.meshes[0]!.primitives[0]!.attributes;
    expect(Object.getPrototypeOf(first)).toBeNull();
    expect(Object.keys(first)).toContain("__proto__");
    // Every byte of the header and the tables, changed three ways: each read
    // either succeeds or is refused with a RangeError.
    const tablesEnd = Math.min(good.length, 1024);
    for (let at = 0; at < tablesEnd; at++) {
      for (const flip of [0x01, 0x80, 0xff]) {
        const bad = good.slice();
        bad[at]! ^= flip;
        try {
          tiles.readDecodedTile(bad.buffer);
        } catch (error) {
          expect(error).toBeInstanceOf(RangeError);
        }
      }
    }
  });
});

// --- The job types, on worker threads ---------------------------------------

/** A pool of Node threads running the content worker's decoder host. */
function threadPool(size: number): WorkerPool {
  return new WorkerPool(size, () => {
    const thread = new NodeWorker(THREAD, {
      workerData: { wasm: WASM_DATA_URL },
    });
    const adapter = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: (message: unknown, transfer?: Transferable[]) =>
        thread.postMessage(message, transfer as never),
      terminate: () => void thread.terminate(),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    thread.on("message", (data) => adapter.onmessage?.({ data }));
    return adapter as unknown as Worker;
  });
}

describe("cesium-runtime's source job types on the pool's workers", () => {
  let pool: WorkerPool | undefined;
  afterEach(() => pool?.destroy());

  /** The pool, with the four source jobs loaded, each pinned to its type. */
  function sourcePool(): WorkerPool {
    pool = threadPool(2);
    for (const job of [
      jobs.SOURCE_OPEN_JOB,
      jobs.SOURCE_FEED_JOB,
      jobs.SOURCE_TILE_JOB,
      jobs.SOURCE_DECODE_JOB,
    ]) {
      pool.loadDecoder(
        job,
        jobs.jobTypesUrl(pathToFileURL(JOBS), WASM_DATA_URL, job),
      );
    }
    return pool;
  }

  const run = <T>(
    p: WorkerPool,
    type: string,
    payload: Record<string, unknown>,
    transfer: ArrayBuffer[] = [],
  ) => p.submit<T>({ type, payload, transfer: () => transfer }).promise;

  it("opens, feeds, asks for a tile and decodes it on workers; the tile comes back copied out once, and reads the same", async () => {
    const p = sourcePool();
    type Step = {
      ready: boolean;
      needs: { kind: string; start?: number; length?: number }[];
      state?: ArrayBuffer;
      index?: ArrayBuffer;
    };
    let s = await run<Step>(p, jobs.SOURCE_OPEN_JOB, { kind: KIND });
    while (!s.ready) {
      expect(s.needs).toHaveLength(1);
      s = await run<Step>(p, jobs.SOURCE_FEED_JOB, {
        kind: KIND,
        state: s.state,
        need: 0,
        bytes: fetchNeed(s.needs[0]!),
      });
    }
    const index = s.index!;
    expect(index).toBeInstanceOf(ArrayBuffer);
    const { needs } = await run<{ needs: Step["needs"] }>(
      p,
      jobs.SOURCE_TILE_JOB,
      {
        kind: KIND,
        index: new Uint8Array(index),
        key: KEY,
      },
    );
    expect(needs).toEqual([
      {
        kind: "range",
        resource: 0,
        start: 32,
        length: tileBytes(LAYERS).length,
      },
    ]);
    const part = fetchNeed(needs[0]!);
    const decoded = await run<{ tile: ArrayBuffer; version: string }>(
      p,
      jobs.SOURCE_DECODE_JOB,
      { kind: KIND, index: new Uint8Array(index), key: KEY, parts: [part] },
      [part.buffer as ArrayBuffer],
    );
    // The part was handed over, not copied.
    expect(part.byteLength).toBe(0);
    expect(decoded.version).toBe(jobs.VERSION);
    expect(Object.prototype.toString.call(decoded.tile)).toBe(
      "[object ArrayBuffer]",
    );
    const tile = tiles.readDecodedTile(decoded.tile);
    for (const view of expectSample(tile)) {
      expect(view.buffer).toBe(decoded.tile);
    }
    // The same bytes as the payload read in the module's own memory.
    const m = await instantiate();
    const inPlace = decodeInPlace(m);
    expect(new Uint8Array(decoded.tile)).toEqual(
      new Uint8Array(m.memory.buffer, inPlace.ptr, inPlace.length),
    );
    m.cesium_runtime_result_release(inPlace.result);
  }, 30_000);

  it("fails a job the runtime refuses with its fixed text: an unknown kind, a forged count, a tile the source doesn't have", async () => {
    const p = sourcePool();
    const unknown = await run(p, jobs.SOURCE_OPEN_JOB, { kind: "mvt" }).catch(
      (e: unknown) => e,
    );
    expect((unknown as Error).message).toBe(
      "cesium-runtime:source-open: a source kind the runtime doesn't read",
    );

    // A layer that states 2^24 features in a few bytes.
    const forged = new Bytes();
    forged.u32(1);
    forged.str("forged");
    forged.u8(1);
    forged.u32(0);
    forged.u32(2 ** 24);
    const forgedArchive = archive([[KEY, forged.bytes()]]);
    const index = new Bytes();
    index.u32(1);
    index.raw(forgedArchive.slice(forgedArchive.length - 32));
    const failed = await run(p, jobs.SOURCE_DECODE_JOB, {
      kind: KIND,
      index: index.bytes(),
      key: KEY,
      parts: [forgedArchive.slice(32, forgedArchive.length - 32)],
    }).catch((e: unknown) => e);
    expect((failed as Error).message).toBe(
      "cesium-runtime:source-decode: a source's bytes end before what they state",
    );

    const missing = await run(p, jobs.SOURCE_TILE_JOB, {
      kind: KIND,
      index: index.bytes(),
      key: { level: 0, x: 0, y: 0 },
    }).catch((e: unknown) => e);
    expect((missing as Error).message).toBe(
      "cesium-runtime:source-tile: a tile the source doesn't have",
    );
  }, 30_000);

  it("pins the job type in the module's URL, as it pins the WebAssembly module", () => {
    const url = new URL(
      jobs.jobTypesUrl(
        "https://cdn.test/jobs.js?v=1",
        "https://cdn.test/r.wasm",
        jobs.SOURCE_DECODE_JOB,
      ),
    );
    expect(url.searchParams.get("v")).toBe("1");
    expect(url.searchParams.get("cesium-runtime-wasm")).toBe(
      "https://cdn.test/r.wasm",
    );
    expect(url.searchParams.get("cesium-runtime-job")).toBe(
      "cesium-runtime:source-decode",
    );
    // Without a job type, the URL is the scale job's, as before.
    expect(
      new URL(
        jobs.jobTypesUrl("https://cdn.test/jobs.js", "https://cdn.test/r.wasm"),
      ).searchParams.has("cesium-runtime-job"),
    ).toBe(false);
  });
});
