// The tileset decode as the engine runs it (CS-1437): `decodeTilesetJson`
// loads the runtime's job types into a pool's workers, here Node threads
// running the content worker's decoder host, and submits tileset JSON's
// bytes, transferred. The tile table comes back transferred, the same
// bytes the module writes in this process, and the engine reads it; a
// refusal rejects with the runtime's fixed text. The engine's job type and
// URL agree with the job types' module.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker as NodeWorker } from "node:worker_threads";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  TILESET_DECODE_JOB,
  decodeTilesetJson,
  tilesetJobTypesUrl,
} from "../packages/core/src/io/tilesetDecode.ts";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import { readTileTable } from "../packages/core/src/streaming/tileTable.ts";
import { decodeTilesetInProcess, loadRuntime } from "./runtimeTilesets.ts";

type JobsModule =
  typeof import("../cesium-runtime/wasm/cesium_runtime_jobs.js");

/** Resolves the package as @cesium/core does: by its name. */
const fromCore = createRequire(
  new URL("../packages/core/package.json", import.meta.url),
);
const JOBS = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_jobs.js");
const WASM_DATA_URL = `data:application/wasm;base64,${readFileSync(
  fromCore.resolve("@cesium/runtime-wasm/cesium_runtime.wasm"),
).toString("base64")}`;
const THREAD = new URL("./fixtures/sources/runtimeThread.mjs", import.meta.url);
const MEMORY_THREAD = new URL(
  "./fixtures/sources/runtimeMemoryThread.mjs",
  import.meta.url,
);
const MODULES = { jobs: pathToFileURL(JOBS), wasm: WASM_DATA_URL };

let jobs: JobsModule;
beforeAll(async () => {
  jobs = (await import(pathToFileURL(JOBS).href)) as JobsModule;
  await loadRuntime();
});

const TILESET = {
  asset: { version: "1.1" },
  geometricError: 100,
  root: {
    boundingVolume: { box: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] },
    geometricError: 10,
    content: { uri: "root.glb" },
    children: [
      { boundingVolume: { sphere: [0, 0, 0, 1] }, content: { uri: "a.glb" } },
    ],
  },
};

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

describe("the tileset decode on the pool's workers", () => {
  let pool: WorkerPool | undefined;
  afterEach(() => pool?.destroy());

  it("names the job type and its URL as the job types' module does", () => {
    expect(TILESET_DECODE_JOB).toBe(jobs.TILESET_DECODE_JOB);
    expect(tilesetJobTypesUrl(MODULES)).toBe(
      jobs.jobTypesUrl(MODULES.jobs, MODULES.wasm, jobs.TILESET_DECODE_JOB),
    );
  });

  it("flattens tileset JSON on a worker: the bytes go over transferred, and the table comes back as the module writes it", async () => {
    pool = threadPool(1);
    const bytes = new TextEncoder().encode(JSON.stringify(TILESET));
    const expected = decodeTilesetInProcess(bytes);
    const json = bytes.slice().buffer;
    const table = await decodeTilesetJson(
      pool,
      json,
      { apply: (t) => t },
      MODULES,
    ).promise;
    // Transferred, not copied: the page's buffer is detached.
    expect(json.byteLength).toBe(0);
    expect(table).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(table)).toEqual(new Uint8Array(expected));
    const read = readTileTable(table);
    expect(read.tiles).toBe(2);
    expect(read.string(read.contentUri[read.firstContent[1]!]!, 5)).toBe(
      "a.glb",
    );
  });

  it("rejects what the runtime refuses, with its fixed text", async () => {
    pool = threadPool(1);
    const json = new TextEncoder().encode('{"root": {}}').buffer;
    await expect(
      decodeTilesetJson(pool, json, { apply: (t) => t }, MODULES).promise,
    ).rejects.toThrow(
      "cesium-runtime:tileset-decode: tile has no supported bounding volume",
    );
  });
});

describe("a worker's runtime instance after a large job", () => {
  interface Answer {
    ok: boolean;
    values?: number[];
    error?: string;
    fetches: number;
    compiles: number;
    keep: number;
    memories: number[];
  }
  let thread: NodeWorker | undefined;
  afterEach(() => thread?.terminate());

  /** The job types on a thread of their own, over the stand-in module. */
  async function jobsThread(version: number) {
    thread = new NodeWorker(MEMORY_THREAD, {
      workerData: {
        jobs: `${pathToFileURL(JOBS).href}?cesium-runtime-wasm=${encodeURIComponent("https://runtime.test/fake.wasm")}`,
        version,
      },
    });
    const answers: Answer[] = [];
    let waiting: ((a: Answer) => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      thread!.on("message", (m: Answer & { ready?: boolean }) => {
        if (m.ready) {
          resolve();
        } else if (waiting) {
          const w = waiting;
          waiting = undefined;
          w(m);
        } else {
          answers.push(m);
        }
      });
    });
    await ready;
    return (pages: number, factor: number): Promise<Answer> =>
      new Promise((resolve) => {
        waiting = resolve;
        thread!.postMessage({
          pages,
          payload: { values: Float32Array.of(1, 2), factor },
        });
      });
  }

  it("keeps the instance while its memory stays small, and makes a fresh one after a job grows it past KEEP_MEMORY_BYTES", async () => {
    const job = await jobsThread(0x000100);
    await job(1, 2);
    const kept = await job(1, 3);
    expect(kept.memories).toEqual([65536]);
    const keepPages = kept.keep / 65536;
    expect(keepPages).toBe(1024);

    // A job that leaves the memory one page past the threshold, then one
    // that runs on a fresh instance, small again.
    await job(keepPages + 1, 2);
    const fresh = await job(1, 5);
    expect(fresh.values).toEqual([5, 10]);
    expect(fresh.memories).toEqual([(keepPages + 1) * 65536, 65536]);
    // The module was fetched and compiled once.
    expect([fresh.fetches, fresh.compiles]).toEqual([1, 1]);

    // At the threshold exactly, the instance stays.
    await job(keepPages, 2);
    const same = await job(keepPages, 2);
    expect(same.memories).toHaveLength(2);
  }, 30_000);

  it("drops the instance after a refused job that grew it, too", async () => {
    const job = await jobsThread(0x000100);
    const refused = await job(1025, 0);
    expect(refused.error).toMatch(/the job failed/);
    const next = await job(1, 2);
    expect(next.ok).toBe(true);
    expect(next.memories).toHaveLength(2);
  }, 30_000);

  it("fetches again after a module of another version", async () => {
    const job = await jobsThread(0x000200);
    expect((await job(1, 2)).error).toMatch(/version 0\.2\.0/);
    const again = await job(1, 2);
    expect(again.error).toMatch(/version 0\.2\.0/);
    expect(again.fetches).toBe(2);
  }, 30_000);
});
