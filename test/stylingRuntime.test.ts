// The styling runtime's WebAssembly package, loaded into the worker pool's
// workers as job types (CS-1324, docs/design/styling-runtime.md, section 6):
// one trivial job end to end on Node threads that run the content worker's
// decoder host, on transferred buffers, with no shared memory; that its
// requests go through the host's `fetch` and name the module pinned when the
// job types loaded, never one a payload names; and 2.0's pin of the
// package's version, which must be the package's, the Cargo workspace's and
// the WebAssembly module's own.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker as NodeWorker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  STYLING_RUNTIME_VERSION,
  STYLING_SCALE_JOB,
  StylingRuntime,
  stylingJobTypesUrl,
  type StylingRuntimeModules,
} from "../packages/core/src/io/stylingRuntime.ts";

// The decoder host, with a host fetch for each job and no usable global one.
const THREAD = new URL("./fixtures/sources/runtimeThread.mjs", import.meta.url);

/** Resolves the package as @cesium/core does: by its name, never a path into cesium-runtime/. */
const fromCore = createRequire(
  new URL("../packages/core/package.json", import.meta.url),
);
const JOBS = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_jobs.js");
const WASM = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime.wasm");
const WASM_BYTES = readFileSync(WASM);

/**
 * The package's files for a Node thread: the jobs module by file URL, and
 * the WebAssembly as a data: URL, since Node's `fetch` reads no file: URL.
 */
const WASM_DATA_URL = `data:application/wasm;base64,${WASM_BYTES.toString("base64")}`;
const MODULES: StylingRuntimeModules = {
  jobs: pathToFileURL(JOBS),
  wasm: WASM_DATA_URL,
};
/** The same job types, with the module at a URL the thread's host fetch answers (runtimeThread.mjs). */
const at = (wasm: string): StylingRuntimeModules => ({
  jobs: MODULES.jobs,
  wasm,
});

/** A pool of `size` Node threads running the content worker's decoder host. */
function threadPool(
  size: number,
  options: { share?: boolean; fetches?: Int32Array } = {},
): WorkerPool {
  return new WorkerPool(size, () => {
    const thread = new NodeWorker(THREAD, {
      workerData: { wasm: WASM_DATA_URL, ...options },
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

describe("the styling runtime's job types on the pool's workers", () => {
  let pool: WorkerPool | undefined;
  afterEach(() => pool?.destroy());

  it("runs the trivial job end to end in WebAssembly on a worker, on transferred buffers", async () => {
    pool = threadPool(2);
    const runtime = new StylingRuntime(pool, MODULES);
    expect(pool.hasDecoder(STYLING_SCALE_JOB)).toBe(true);

    const values = Float32Array.of(1, 2, -4.5, 0.25, Number.NaN);
    const job = runtime.scale(values, 2);
    // Posted at once to an idle worker: the column was handed over, not copied.
    expect(values.byteLength).toBe(0);
    const out = await job.promise;
    expect(out.version).toBe(STYLING_RUNTIME_VERSION);
    expect([...out.values.subarray(0, 4)]).toEqual([2, 4, -9, 0.5]);
    expect(out.values[4]).toBeNaN();
    // The answer came back in a plain buffer: no shared memory anywhere.
    expect(out.values.buffer).toBeInstanceOf(ArrayBuffer);
    expect(Object.prototype.toString.call(out.values.buffer)).toBe(
      "[object ArrayBuffer]",
    );
  }, 30_000);

  // The old JSON form's conformance fixture held the values a JSON number
  // can't (a negative zero, NaN, both infinities; CS-1208 retired it). The
  // runtime's public job types can carry them, so this reads them back
  // through `cesium-runtime:scale`, bit for bit. The format's other vectors
  // (programs, extension tables, malformed files) have no public job type.
  it("reads back negative zero, NaN and the infinities through the job, bit for bit", async () => {
    pool = threadPool(1);
    const runtime = new StylingRuntime(pool, MODULES);
    const specials = [-0, 0, Number.NaN, Infinity, -Infinity, 1e-45, 3.4e38];
    const bits = (column: Float32Array) => [
      ...new Uint32Array(column.slice().buffer),
    ];
    const input = Float32Array.from(specials);
    const expectedIdentity = bits(input);

    const same = await runtime.scale(input.slice(), 1).promise;
    expect(bits(same.values)).toEqual(expectedIdentity);

    // A factor of -1 flips every sign, a zero's and an infinity's included.
    // NaN's payload is the platform's to choose, so only that it stays NaN.
    const flipped = await runtime.scale(input.slice(), -1).promise;
    expect(Object.is(flipped.values[0], 0)).toBe(true);
    expect(Object.is(flipped.values[1], -0)).toBe(true);
    expect(flipped.values[2]).toBeNaN();
    expect(flipped.values[3]).toBe(-Infinity);
    expect(flipped.values[4]).toBe(Infinity);
    expect(flipped.values[5]).toBe(-Math.fround(1e-45));
    expect(flipped.values[6]).toBe(-Math.fround(3.4e38));
  }, 30_000);

  it("runs jobs on both workers at once: a large column, a small one and an empty one", async () => {
    pool = threadPool(2);
    const runtime = new StylingRuntime(pool, MODULES);
    const big = new Float32Array(1 << 20).fill(3);
    const [a, b, c] = await Promise.all([
      runtime.scale(big, 0.5).promise,
      runtime.scale(Float32Array.of(10, 20), -1).promise,
      runtime.scale(new Float32Array(0), 2).promise,
    ]);
    expect(a.values.length).toBe(1 << 20);
    expect(a.values[0]).toBe(1.5);
    expect(a.values[(1 << 20) - 1]).toBe(1.5);
    expect([...b.values]).toEqual([-10, -20]);
    expect(c.values.length).toBe(0);
  }, 30_000);

  it("refuses a column in shared memory before anything is posted", () => {
    const submitted: unknown[] = [];
    const runtime = new StylingRuntime(
      {
        loadDecoder: () => {},
        submit: (spec) => {
          submitted.push(spec);
          return {} as never;
        },
      },
      MODULES,
    );
    const shared = new Float32Array(new SharedArrayBuffer(16));
    expect(() => runtime.scale(shared, 2)).toThrow(/not shared memory/);
    expect(submitted).toEqual([]);
  });

  it("fails a job whose module isn't WebAssembly, without the URL in the message", async () => {
    pool = threadPool(1);
    const runtime = new StylingRuntime(
      pool,
      at("data:application/wasm;base64,AAAA"),
    );
    const error = await runtime
      .scale(Float32Array.of(1), 2)
      .promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).not.toContain("data:");
  }, 30_000);

  it("fails an HTTP failure without the URL in the message, and loads the module again on the next job", async () => {
    pool = threadPool(1);
    const missing = new StylingRuntime(
      pool,
      at("https://runtime.test/missing.wasm"),
    );
    const failed = await missing
      .scale(Float32Array.of(1), 2)
      .promise.catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(Error);
    expect((failed as Error).message).toMatch(/HTTP 404/);
    expect((failed as Error).message).not.toMatch(/runtime\.test|https?:/);

    // A fresh pool: its host answers 503 once, then the real module. The
    // failed load isn't kept, so the second job runs.
    pool.destroy();
    pool = threadPool(1);
    const flaky = new StylingRuntime(
      pool,
      at("https://runtime.test/flaky.wasm"),
    );
    const first = await flaky
      .scale(Float32Array.of(1), 2)
      .promise.catch((e: unknown) => e);
    expect((first as Error).message).toMatch(/HTTP 503/);
    expect((first as Error).message).not.toMatch(/runtime\.test|https?:/);
    const second = await flaky.scale(Float32Array.of(3), 3).promise;
    expect([...second.values]).toEqual([9]);
  }, 30_000);

  it("asks the host's fetch for the module, never the global one, and only the pinned module", async () => {
    pool = threadPool(1);
    const runtime = new StylingRuntime(
      pool,
      at("https://runtime.test/real.wasm"),
    );
    // A payload that names another module (an old shape, or a forged one)
    // is ignored: the module was pinned when the job types loaded.
    const out = await pool.submit<{ values: Float32Array }>({
      type: STYLING_SCALE_JOB,
      payload: {
        values: Float32Array.of(2, 4),
        factor: 5,
        wasm: "https://evil.test/other.wasm",
      },
      transfer: (payload) => [(payload.values as Float32Array).buffer],
    }).promise;
    expect([...out.values]).toEqual([10, 20]);
    await runtime.scale(Float32Array.of(1), 1).promise;
    const asked = await pool.request<string[]>("test:requests", {});
    expect(asked).toEqual(["https://runtime.test/real.wasm"]);
  }, 30_000);

  it("refuses a job whose host gives it no fetch", async () => {
    const { default: scale } = (await import(
      `${pathToFileURL(JOBS).href}?cesium-runtime-wasm=${encodeURIComponent("https://runtime.test/real.wasm")}&nofetch`
    )) as {
      default: (payload: object, context?: object) => Promise<unknown>;
    };
    await expect(
      scale({ values: Float32Array.of(1), factor: 2 }, {}),
    ).rejects.toThrow(/gave its job no `fetch`/);
  });

  it("refuses a job when the job types loaded without a module's URL", async () => {
    const { default: scale } = (await import(
      `${pathToFileURL(JOBS).href}?unpinned`
    )) as {
      default: (payload: object, context?: object) => Promise<unknown>;
    };
    await expect(
      scale(
        { values: Float32Array.of(1), factor: 2 },
        { fetch: () => Promise.reject(new Error("not asked")) },
      ),
    ).rejects.toThrow(/loaded without their WebAssembly module's URL/);
  });

  it("is reached through the pool once, with the shipped files", () => {
    const loads: [string, string][] = [];
    pool = new WorkerPool(1, () => ({}) as Worker);
    const load = pool.loadDecoder.bind(pool);
    pool.loadDecoder = (type, url) => {
      loads.push([type, String(url)]);
      load(type, url);
    };
    const first = pool.stylingRuntime();
    expect(pool.stylingRuntime()).toBe(first);
    expect(loads).toHaveLength(1);
    expect(loads[0]![0]).toBe(STYLING_SCALE_JOB);
    const loaded = new URL(loads[0]![1]);
    expect(loaded.pathname).toMatch(/cesium_runtime_jobs[^/]*\.js$/);
    // The module's URL is pinned in the job types' own.
    expect(loaded.searchParams.get("cesium-runtime-wasm")).toMatch(
      /cesium_runtime[^/]*\.wasm$/,
    );
  });

  it("writes the pinned URL as the job types' own helper does", async () => {
    const jobs = (await import(pathToFileURL(JOBS).href)) as {
      jobTypesUrl: (jobs: string | URL, wasm: string | URL) => string;
    };
    for (const modules of [
      MODULES,
      {
        jobs: "https://cdn.test/assets/cesium_runtime_jobs-AbC.js?v=3",
        wasm: new URL("https://cdn.test/assets/cesium_runtime-Zz9.wasm"),
      },
    ]) {
      expect(stylingJobTypesUrl(modules)).toBe(
        jobs.jobTypesUrl(modules.jobs, modules.wasm),
      );
    }
    // An existing query stays.
    expect(
      new URL(
        stylingJobTypesUrl({
          jobs: "https://cdn.test/j.js?v=3",
          wasm: "https://cdn.test/m.wasm",
        }),
      ).searchParams.get("v"),
    ).toBe("3");
  });

  // CS-2004: the pool compiles the module once for every job type on every
  // worker (`DecoderContext.wasmModule`), rather than once per job type per
  // worker. The threads count their fetches of the module in shared memory.
  it("compiles the module once for the whole pool, across job types and workers", async () => {
    const font = new Uint8Array(
      readFileSync(
        new URL(
          "../cesium-runtime/wasm/fonts/NotoSans-Latin-Regular.ttf",
          import.meta.url,
        ),
      ),
    );
    const runJobs = async (share: boolean) => {
      const fetches = new Int32Array(new SharedArrayBuffer(4));
      pool = threadPool(2, { share, fetches });
      const runtime = new StylingRuntime(
        pool,
        at("https://runtime.test/real.wasm"),
      );
      const jobs = Array.from({ length: 4 }, () => [
        runtime.scale(Float32Array.of(1, 2), 3).promise,
        runtime.glyphTable(font).promise,
      ]).flat();
      const out = await Promise.all(jobs);
      pool.destroy();
      pool = undefined;
      return { out, fetched: Atomics.load(fetches, 0) };
    };
    const shared = await runJobs(true);
    expect(shared.fetched).toBe(1);
    for (const result of shared.out) {
      expect(result.version).toBe(STYLING_RUNTIME_VERSION);
    }
    // Without it, each job type on each worker fetches and compiles its own.
    const apart = await runJobs(false);
    expect(apart.fetched).toBeGreaterThan(1);
  }, 30_000);
});

describe("2.0's pin of the runtime's package", () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");

  it("is the package's version, the Cargo workspace's and the module's own", async () => {
    const core = JSON.parse(read("../packages/core/package.json"));
    const pkg = JSON.parse(read("../cesium-runtime/wasm/package.json"));
    const cargo = read("../cesium-runtime/Cargo.toml");
    const workspaceVersion =
      /\[workspace\.package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1];
    // An exact version, never a range: 2.0 runs one build of the runtime.
    expect(core.devDependencies["@cesium/runtime-wasm"]).toBe(
      STYLING_RUNTIME_VERSION,
    );
    expect(pkg.name).toBe("@cesium/runtime-wasm");
    expect(pkg.version).toBe(STYLING_RUNTIME_VERSION);
    expect(workspaceVersion).toBe(STYLING_RUNTIME_VERSION);

    const jobs = (await import(pathToFileURL(JOBS).href)) as {
      VERSION: string;
      SCALE_JOB: string;
    };
    expect(jobs.VERSION).toBe(STYLING_RUNTIME_VERSION);
    expect(jobs.SCALE_JOB).toBe(STYLING_SCALE_JOB);

    const { instance } = await WebAssembly.instantiate(WASM_BYTES, {});
    const packed = (instance.exports.cesium_runtime_version as () => number)();
    const [major, minor, patch] =
      STYLING_RUNTIME_VERSION.split(".").map(Number);
    expect(packed).toBe((major! << 16) | (minor! << 8) | patch!);
  });

  // The module's size record (CS-2004), as the shader module's: bytes here,
  // and `build.mjs --check` holds the brotli figure.
  it("records the committed module's size in bytes", () => {
    const bytes = readFileSync(WASM);
    expect(
      JSON.parse(read("../cesium-runtime/wasm/cesium_runtime.size.json")),
    ).toMatchObject({ bytes: bytes.length });
  });
});
