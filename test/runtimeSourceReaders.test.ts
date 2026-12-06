// cesium-runtime's MVT and PMTiles readers (CS-1798) on worker threads, in
// the runtime's WebAssembly, through the source job types a viewer's pool
// loads: a host opens an MVT source by URL template and a PMTiles archive
// by byte range, fetches every need itself (the archive's leaf directory
// through the tile step's state), and reads the decoded tiles back. A tile
// the runtime refuses fails its job with fixed text, and the worker goes on.
// The recorded tile and archive are the runtime's own fixtures
// (cesium-runtime/crates/source/fixtures/, written by its tests/fixtures.rs
// from the specifications, with no provider's data).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker as NodeWorker } from "node:worker_threads";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";

type TileModule =
  typeof import("../cesium-runtime/wasm/cesium_runtime_tile.js");
type JobsModule =
  typeof import("../cesium-runtime/wasm/cesium_runtime_jobs.js");
type DecodedTile = ReturnType<TileModule["readDecodedTile"]>;

/** Resolves the package as @cesium/core does: by its name. */
const fromCore = createRequire(
  new URL("../packages/core/package.json", import.meta.url),
);
const JOBS = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_jobs.js");
const TILE = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_tile.js");
const WASM_DATA_URL = `data:application/wasm;base64,${readFileSync(
  fromCore.resolve("@cesium/runtime-wasm/cesium_runtime.wasm"),
).toString("base64")}`;
const THREAD = new URL("./fixtures/sources/runtimeThread.mjs", import.meta.url);

const FIXTURES = new URL(
  "../cesium-runtime/crates/source/fixtures/",
  import.meta.url,
);
const SAMPLE_MVT = new Uint8Array(
  readFileSync(new URL("sample.mvt", FIXTURES)),
);
const SAMPLE_PMTILES = new Uint8Array(
  readFileSync(new URL("sample.pmtiles", FIXTURES)),
);

const MVT = "cesium-runtime:mvt";
const PMTILES = "cesium-runtime:pmtiles";
/** The recorded tile's key, and the archive's other tile's, next along its curve. */
const KEY = { level: 10, x: 301, y: 385 };
const NEXT = { level: 10, x: 301, y: 384 };

let tiles: TileModule;
let jobs: JobsModule;
beforeAll(async () => {
  tiles = (await import(pathToFileURL(TILE).href)) as TileModule;
  jobs = (await import(pathToFileURL(JOBS).href)) as JobsModule;
});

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

interface Need {
  kind: string;
  resource: number;
  start?: number;
  length?: number;
  key?: typeof KEY;
}
interface Step {
  ready: boolean;
  needs: Need[];
  state?: ArrayBuffer;
  index?: ArrayBuffer;
}

/** The host's fetch from the archive in memory: a range past the end gives what there is. */
function range(need: Need): Uint8Array {
  expect(need.kind).toBe("range");
  return SAMPLE_PMTILES.slice(need.start!, need.start! + need.length!);
}

/** The names and modes of a tile's meshes. */
function shape(tile: DecodedTile) {
  return tile.meshes.map((m) => [m.name, m.primitives.map((p) => p.mode)]);
}

/** A STRING property's rows, as text. */
function texts(tile: DecodedTile, table: number, name: string): string[] {
  const p = tile.propertyTables[table]!.properties.find(
    (q) => q.name === name,
  )!;
  expect(p.type).toBe("STRING");
  const offsets = p.stringOffsets!;
  const decoder = new TextDecoder();
  const out: string[] = [];
  for (let row = 0; row + 1 < offsets.length; row++) {
    out.push(
      decoder.decode(p.values.subarray(offsets[row]!, offsets[row + 1]!)),
    );
  }
  return out;
}

/**
 * A step payload (crates/source/src/step.rs) with no needs and no data:
 * version `major.minor`, and `what` at 16.
 */
function stepBytes(what: number, major = 0, minor = 2): Uint8Array {
  const out = new Uint8Array(32);
  const v = new DataView(out.buffer);
  [0x53535243, major | (minor << 16), 32, 32, what, 0, 40, 0].forEach(
    (word, i) => v.setUint32(4 * i, word, true),
  );
  return out;
}

/**
 * Runs one source job on a Node thread whose module answers `step`, so the
 * job types' own reading of a step is what the test sees: the WebAssembly
 * instance is replaced by plain functions, before the job types load.
 * Answers "read" when the job types took the step, else their message.
 */
function withForgedStep(
  job: Parameters<JobsModule["jobTypesUrl"]>[2],
  payload: Record<string, unknown>,
  step: Uint8Array,
): Promise<string> {
  const code = `
    const { parentPort, workerData } = require("node:worker_threads");
    const memory = { buffer: new ArrayBuffer(1 << 16) };
    const step = new Uint8Array(workerData.step);
    new Uint8Array(memory.buffer, 1024, step.length).set(step);
    let next = 8192;
    const exports = {
      memory,
      cesium_runtime_version: () => workerData.version,
      cesium_runtime_alloc: (n) => ((next += n), next - n),
      cesium_runtime_free: () => {},
      cesium_runtime_source_open: () => 1,
      cesium_runtime_source_feed: () => 1,
      cesium_runtime_source_tile: () => 1,
      cesium_runtime_result_status: () => 0,
      cesium_runtime_result_data: () => 1024,
      cesium_runtime_result_bytes: () => step.length,
      cesium_runtime_result_release: () => {},
    };
    // The job types compile the module, then instantiate it (CS-1437 keeps
    // the compiled module): both are replaced, so no real module is read.
    WebAssembly.compile = async () => ({});
    // instantiate(module) answers the instance itself; instantiate(bytes)
    // answers { instance }: the stub answers both shapes.
    WebAssembly.instantiate = async () => ({ exports, instance: { exports } });
    import(workerData.url)
      .then(({ default: run }) =>
        run(workerData.payload, {
          fetch: async () => new Response(new ArrayBuffer(8)),
        }),
      )
      .then(
        () => parentPort.postMessage("read"),
        (e) => parentPort.postMessage(String(e.message)),
      );
  `;
  const [major, minor, patch] = jobs.VERSION.split(".").map(Number);
  const thread = new NodeWorker(code, {
    eval: true,
    workerData: {
      url: jobs.jobTypesUrl(
        pathToFileURL(JOBS),
        "https://runtime.test/forged.wasm",
        job,
      ),
      version: (major! << 16) | (minor! << 8) | patch!,
      payload,
      step,
    },
  });
  return new Promise<string>((resolve, reject) => {
    thread.once("message", (message: string) => {
      void thread.terminate();
      resolve(message);
    });
    thread.once("error", reject);
  });
}

describe("the source job types' reading of a step", () => {
  const tile = {
    kind: PMTILES,
    index: new Uint8Array(1),
    key: { level: 0, x: 0, y: 0 },
  };

  it("refuses a step of an unknown version or kind, or one the call doesn't answer", async () => {
    const tileJob = jobs.SOURCE_TILE_JOB;
    const openJob = jobs.SOURCE_OPEN_JOB;
    const unread = `${tileJob}: the runtime's step isn't one these job types read`;
    const unkind = (job: string) =>
      `${job}: a step of a kind these job types don't read here`;
    // What these job types read: 0.1 and 0.2; tile answers 0 or 2, open 0 or 1.
    expect(await withForgedStep(tileJob, tile, stepBytes(2))).toBe("read");
    expect(await withForgedStep(tileJob, tile, stepBytes(0))).toBe("read");
    expect(await withForgedStep(tileJob, tile, stepBytes(2, 0, 1))).toBe(
      "read",
    );
    expect(await withForgedStep(openJob, { kind: PMTILES }, stepBytes(1))).toBe(
      "read",
    );
    // Versions they don't know.
    expect(await withForgedStep(tileJob, tile, stepBytes(2, 0, 3))).toBe(
      unread,
    );
    expect(await withForgedStep(tileJob, tile, stepBytes(2, 0, 0))).toBe(
      unread,
    );
    expect(await withForgedStep(tileJob, tile, stepBytes(2, 1, 2))).toBe(
      unread,
    );
    // Kinds they don't know, or the call doesn't answer.
    expect(await withForgedStep(tileJob, tile, stepBytes(3))).toBe(
      unkind(tileJob),
    );
    expect(await withForgedStep(tileJob, tile, stepBytes(1))).toBe(
      unkind(tileJob),
    );
    expect(await withForgedStep(openJob, { kind: PMTILES }, stepBytes(2))).toBe(
      unkind(openJob),
    );
  }, 30_000);
});

describe("cesium-runtime's MVT and PMTiles readers on the pool's workers", () => {
  let pool: WorkerPool | undefined;
  afterEach(() => pool?.destroy());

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

  /** Decodes a tile from its parts on a worker, and reads it. */
  async function decode(
    p: WorkerPool,
    kind: string,
    index: ArrayBuffer,
    key: typeof KEY,
    parts: Uint8Array[],
  ): Promise<{ tile: DecodedTile; bytes: ArrayBuffer }> {
    const decoded = await run<{ tile: ArrayBuffer }>(
      p,
      jobs.SOURCE_DECODE_JOB,
      { kind, index: new Uint8Array(index), key, parts },
    );
    return { tile: tiles.readDecodedTile(decoded.tile), bytes: decoded.tile };
  }

  it("reads an MVT tile by URL template: ready at open, one tile need, three layers back", async () => {
    const p = sourcePool();
    const opened = await run<Step>(p, jobs.SOURCE_OPEN_JOB, { kind: MVT });
    expect(opened.ready).toBe(true);
    const index = opened.index!;
    const { needs, state } = await run<{ needs: Need[]; state?: ArrayBuffer }>(
      p,
      jobs.SOURCE_TILE_JOB,
      { kind: MVT, index: new Uint8Array(index), key: KEY },
    );
    // The host expands its template at the key and fetches it.
    expect(needs).toEqual([{ kind: "tile", resource: 0, key: KEY }]);
    expect(state).toBeUndefined();
    const { tile } = await decode(p, MVT, index, KEY, [SAMPLE_MVT.slice()]);
    expect(tile.sourceCrs).toBe(4979);
    expect(shape(tile)).toEqual([
      ["places", ["POINTS"]],
      ["roads", ["LINE_STRIP"]],
      ["water", ["LINE_LOOP"]],
    ]);
    expect(tile.propertyTables.map((t) => [t.name, t.count])).toEqual([
      ["places", 3],
      ["roads", 3],
      ["water", 2],
    ]);
    expect(texts(tile, 0, "name")).toEqual(["Harbor", "Ridge", ""]);
    expect(texts(tile, 2, "kind")).toEqual(["lake", "pond"]);
    // Each feature's id in its table's source IDs (decoded tile 0.2), apart
    // from the properties.
    expect(tile.version).toEqual({ major: 0, minor: 2 });
    const roads = tile.propertyTables[1]!;
    expect(roads.properties.map((p) => p.name)).toEqual([
      "class",
      "lanes",
      "width",
    ]);
    expect([...roads.sourceIds!]).toEqual([1n, 2n, 3n]);
    expect(roads.sourceIdValidity).toBeUndefined();
    expect(tile.propertyTables[2]!.sourceIds).toBeUndefined();
    // A ring's loop, with restarts between rings.
    const water = tile.meshes[2]!.primitives[0]!;
    expect(water.primitiveRestart).toBe(true);
    expect([...water.indices!.data].slice(0, 6)).toEqual([
      0, 1, 2, 3, 0xffffffff, 4,
    ]);
    // Longitudes and latitudes within the tile (level 10, column 301, row 385), and a little past it.
    const source = tile.meshes[0]!.primitives[0]!.attributes._SOURCE_POSITION!
      .data as Float64Array;
    for (let v = 0; v < source.length; v += 3) {
      expect(source[v]!).toBeGreaterThan(-74.54);
      expect(source[v]!).toBeLessThan(-73.47);
      expect(source[v + 1]!).toBeGreaterThan(40.1);
      expect(source[v + 1]!).toBeLessThan(41.0);
      expect(source[v + 2]).toBe(0);
    }
  }, 30_000);

  it("reads a PMTiles archive by range, its leaf directory through the tile step's state, as the MVT reader does", async () => {
    const p = sourcePool();
    let s = await run<Step>(p, jobs.SOURCE_OPEN_JOB, { kind: PMTILES });
    expect(s.needs).toEqual([
      { kind: "range", resource: 0, start: 0, length: 16_384 },
    ]);
    while (!s.ready) {
      s = await run<Step>(p, jobs.SOURCE_FEED_JOB, {
        kind: PMTILES,
        state: s.state,
        need: 0,
        bytes: range(s.needs[0]!),
      });
    }
    let index = s.index!;
    // The root points to a leaf the index doesn't hold: the tile step asks
    // for it first, with a state to feed.
    let leaves = 0;
    let answer = await run<{ needs: Need[]; state?: ArrayBuffer }>(
      p,
      jobs.SOURCE_TILE_JOB,
      { kind: PMTILES, index: new Uint8Array(index), key: KEY },
    );
    while (answer.state) {
      leaves++;
      expect(leaves).toBe(1);
      const fed = await run<Step>(p, jobs.SOURCE_FEED_JOB, {
        kind: PMTILES,
        state: answer.state,
        need: 0,
        bytes: range(answer.needs[0]!),
      });
      expect(fed.ready).toBe(true);
      index = fed.index!;
      answer = await run(p, jobs.SOURCE_TILE_JOB, {
        kind: PMTILES,
        index: new Uint8Array(index),
        key: KEY,
      });
    }
    expect(answer.needs).toHaveLength(1);
    const fromArchive = await decode(
      p,
      PMTILES,
      index,
      KEY,
      answer.needs.map(range),
    );
    // The same decoded tile, byte for byte, as the MVT reader's of the recorded tile.
    const mvt = await run<Step>(p, jobs.SOURCE_OPEN_JOB, { kind: MVT });
    const direct = await decode(p, MVT, mvt.index!, KEY, [SAMPLE_MVT.slice()]);
    expect(new Uint8Array(fromArchive.bytes)).toEqual(
      new Uint8Array(direct.bytes),
    );

    // The other tile is in a leaf of its own: one more leaf, then one layer.
    answer = await run(p, jobs.SOURCE_TILE_JOB, {
      kind: PMTILES,
      index: new Uint8Array(index),
      key: NEXT,
    });
    expect(answer.state).toBeInstanceOf(ArrayBuffer);
    const fed = await run<Step>(p, jobs.SOURCE_FEED_JOB, {
      kind: PMTILES,
      state: answer.state,
      need: 0,
      bytes: range(answer.needs[0]!),
    });
    answer = await run(p, jobs.SOURCE_TILE_JOB, {
      kind: PMTILES,
      index: new Uint8Array(fed.index!),
      key: NEXT,
    });
    const next = await decode(
      p,
      PMTILES,
      fed.index!,
      NEXT,
      answer.needs.map(range),
    );
    expect(shape(next.tile)).toEqual([["places", ["POINTS"]]]);
    expect(texts(next.tile, 0, "name")).toEqual(["Cove"]);

    // A tile the archive doesn't hold: no needs, and an empty tile.
    const missing = { level: 3, x: 1, y: 1 };
    answer = await run(p, jobs.SOURCE_TILE_JOB, {
      kind: PMTILES,
      index: new Uint8Array(fed.index!),
      key: missing,
    });
    expect(answer).toMatchObject({ needs: [] });
    const empty = await decode(p, PMTILES, fed.index!, missing, []);
    expect(empty.tile.meshes).toEqual([]);
  }, 30_000);

  it("keeps a feature's id apart from its properties: keys named id and mvt:id are properties", async () => {
    const p = sourcePool();
    const mvt = await run<Step>(p, jobs.SOURCE_OPEN_JOB, { kind: MVT });
    // One layer "n" with keys "id" and "mvt:id", and one point feature of
    // id 42 that has both: "id" is "p", "mvt:id" is 99.
    const text = (s: string) => [...new TextEncoder().encode(s)];
    const field = (tag: number, body: number[]) => [tag, body.length, ...body];
    const feature = [
      ...[0x08, 42], // id
      ...field(0x12, [0, 0, 1, 1]), // tags
      ...[0x18, 1], // type POINT
      ...field(0x22, [9, 2, 2]), // geometry: MoveTo (1, 1)
    ];
    const layer = [
      ...field(0x0a, text("n")),
      ...field(0x12, feature),
      ...field(0x1a, text("id")),
      ...field(0x1a, text("mvt:id")),
      ...field(0x22, field(0x0a, text("p"))), // a string value
      ...field(0x22, [0x20, 99]), // an int value
    ];
    const { tile, bytes } = await decode(p, MVT, mvt.index!, KEY, [
      new Uint8Array(field(0x1a, layer)),
    ]);
    const table = tile.propertyTables[0]!;
    expect(table.properties.map((q) => q.name)).toEqual(["id", "mvt:id"]);
    expect(texts(tile, 0, "id")).toEqual(["p"]);
    const old = table.properties[1]!;
    expect([...(old.values as BigInt64Array)]).toEqual([99n]);
    expect([...table.sourceIds!]).toEqual([42n]);
    expect(table.sourceIdValidity).toBeUndefined();

    // The JavaScript reader checks the slot: a validity that isn't one bit
    // per row is refused; a 0.1 record (20 bytes) has no source IDs.
    const record = new DataView(bytes).getUint32(48 + 12 * 6, true);
    const forged = bytes.slice(0);
    const fv = new DataView(forged);
    fv.setUint32(record + 24, fv.getUint32(record + 20, true), true);
    expect(() => tiles.readDecodedTile(forged)).toThrow(
      /source IDs that don't fit/,
    );
    const older = bytes.slice(0);
    const ov = new DataView(older);
    ov.setUint16(6, 1, true);
    ov.setUint32(48 + 12 * 6 + 8, 20, true);
    const read = tiles.readDecodedTile(older);
    expect(read.version).toEqual({ major: 0, minor: 1 });
    expect(read.propertyTables[0]!.sourceIds).toBeUndefined();
    expect(read.propertyTables[0]!.properties).toHaveLength(2);
  }, 30_000);

  it("fails a hostile tile or archive with the runtime's fixed text, and the worker goes on", async () => {
    const p = sourcePool();
    const mvt = await run<Step>(p, jobs.SOURCE_OPEN_JOB, { kind: MVT });
    const fail = (kind: string, payload: Record<string, unknown>) =>
      run(p, kind, payload).then(
        () => "decoded",
        (e: unknown) => (e as Error).message,
      );

    // A MoveTo of 2^29 - 1 points with no parameters after it: one layer
    // named "l", one point feature.
    const geometry = [0x22, 5, 0xf9, 0xff, 0xff, 0xff, 0x0f]; // field 4, packed: the command
    const feature = [0x18, 1, ...geometry]; // type POINT, then the geometry
    const layer = [0x0a, 1, 0x6c, 0x12, feature.length, ...feature];
    const forged = new Uint8Array([0x1a, layer.length, ...layer]);
    expect(
      await fail(jobs.SOURCE_DECODE_JOB, {
        kind: MVT,
        index: new Uint8Array(mvt.index!),
        key: KEY,
        parts: [forged],
      }),
    ).toBe(
      "cesium-runtime:source-decode: an MVT geometry that ends inside a command",
    );
    // A tile cut short.
    expect(
      await fail(jobs.SOURCE_DECODE_JOB, {
        kind: MVT,
        index: new Uint8Array(mvt.index!),
        key: KEY,
        parts: [SAMPLE_MVT.slice(0, 40)],
      }),
    ).toBe(
      "cesium-runtime:source-decode: a protobuf message ends inside a field",
    );
    // An archive of raster tiles is imagery, not this reader's.
    const raster = SAMPLE_PMTILES.slice(0, 16_384);
    raster[99] = 2;
    const opened = await run<Step>(p, jobs.SOURCE_OPEN_JOB, {
      kind: PMTILES,
    });
    expect(
      await fail(jobs.SOURCE_FEED_JOB, {
        kind: PMTILES,
        state: opened.state,
        need: 0,
        bytes: raster,
      }),
    ).toBe(
      "cesium-runtime:source-feed: a PMTiles archive of tiles other than MVT",
    );
    // The same workers still decode the recorded tile.
    const { tile } = await decode(p, MVT, mvt.index!, KEY, [
      SAMPLE_MVT.slice(),
    ]);
    expect(tile.meshes).toHaveLength(3);
  }, 30_000);
});
