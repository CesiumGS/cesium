// The runtime's job types for a browser's worker pool (CS-1324): a module a
// viewer loads by URL into each of its workers, whose default export runs one
// job, a pure function of its payload, with its columns transferred in and
// out. No shared memory is required. Cesium 2.0 loads it with
// `WorkerPool.loadDecoder` (its decoders take this shape).
//
// The module imports nothing, so a bundler can ship it as a file of its own,
// unchanged. Two things come from the host, never from a job's payload:
//
// - The WebAssembly module's URL is pinned when the job types load: the
//   viewer puts it in this module's own URL, as `?cesium-runtime-wasm=<url>`
//   (`jobTypesUrl`), and a payload that names another module is ignored. A
//   different URL is a different module instance, with its own state.
// - Every request goes through the job's context (`context.fetch`), which a
//   viewer's decoder host makes through the page's provider: its origin
//   rules, hooks and credentials apply. The module never calls the global
//   `fetch` (test/fetchSeam.test.ts scans this file for it), and a host
//   without one refuses the job.
//
// Each worker instantiates the WebAssembly module once.

/** The package's version: the module's must be this one. */
export const VERSION = "0.1.0";

/** The trivial job: a single-precision column multiplied by a factor. */
export const SCALE_JOB = "cesium-runtime:scale";

/** The query parameter that carries the WebAssembly module's URL. */
const WASM_PARAM = "cesium-runtime-wasm";

/**
 * This module's URL, with the WebAssembly module's pinned in it: what a
 * viewer passes to its pool's `loadDecoder`. `jobsUrl` may already have a
 * query, and keeps it.
 * @param {string | URL} jobsUrl where this module is served
 * @param {string | URL} wasmUrl where the WebAssembly module is served
 * @returns {string}
 */
export function jobTypesUrl(jobsUrl, wasmUrl) {
  const url = new URL(String(jobsUrl));
  url.searchParams.set(WASM_PARAM, String(wasmUrl));
  return url.href;
}

/** The URL this instance of the module was loaded with, or undefined. */
const PINNED = new URL(import.meta.url).searchParams.get(WASM_PARAM) ?? "";

/** A job's status from the module (crates/wasm/src/lib.rs). */
const STATUS_OK = 0;

/** `major << 16 | minor << 8 | patch`, as the module reports its version. */
function packed(version) {
  const [major, minor, patch] = version.split(".").map(Number);
  return (major << 16) | (minor << 8) | patch;
}

function unpacked(value) {
  return `${value >>> 16}.${(value >>> 8) & 0xff}.${value & 0xff}`;
}

/** The instance's exports, loading or loaded; undefined after a failed load. */
let loading;

/**
 * The pinned module, instantiated once. A failed load fails each job that
 * waits on it, and the next job loads it again. No message carries the URL.
 * @param {(url: string) => Promise<Response>} get the job context's fetch
 */
function runtime(get) {
  if (loading === undefined) {
    if (PINNED === "") {
      return Promise.reject(
        new Error(
          "cesium-runtime: these job types were loaded without their WebAssembly module's URL (jobTypesUrl)",
        ),
      );
    }
    const attempt = (async () => {
      const response = await get(PINNED);
      if (!response.ok) {
        throw new Error(
          `cesium-runtime: its WebAssembly module didn't load (HTTP ${response.status})`,
        );
      }
      const { instance } = await WebAssembly.instantiate(
        await response.arrayBuffer(),
        {},
      );
      const exports = instance.exports;
      const version = exports.cesium_runtime_version();
      if (version !== packed(VERSION)) {
        throw new Error(
          `cesium-runtime: its WebAssembly module is version ${unpacked(version)}; these job types are ${VERSION}`,
        );
      }
      return exports;
    })();
    loading = attempt;
    attempt.catch(() => {
      if (loading === attempt) {
        loading = undefined;
      }
    });
  }
  return loading;
}

/**
 * `cesium-runtime:scale`: `values` (a Float32Array, transferred) times
 * `factor`, computed in the WebAssembly module. The answer comes back in the
 * same buffer, transferred again.
 * @param {{ values?: unknown, factor?: unknown }} payload
 * @param {{ signal?: AbortSignal, fetch?: (url: string) => Promise<Response> }} [context]
 * @returns {Promise<{ result: { values: Float32Array, version: string }, transfer: ArrayBuffer[] }>}
 */
export default async function scale(payload, context) {
  const { values, factor } = payload;
  if (!(values instanceof Float32Array)) {
    throw new TypeError("cesium-runtime:scale: `values` is a Float32Array");
  }
  if (typeof factor !== "number") {
    throw new TypeError("cesium-runtime:scale: `factor` is a number");
  }
  const get = context?.fetch;
  if (typeof get !== "function") {
    throw new Error(
      "cesium-runtime:scale: the host gave its job no `fetch`, and these job types make no request of their own",
    );
  }
  const exports = await runtime(get);
  context.signal?.throwIfAborted();
  const bytes = values.byteLength;
  if (bytes > 0) {
    // An unsigned address: the module's pointers are u32, and a block above
    // 2 GiB would read as negative. The module's memory never shrinks, so a
    // worker keeps the room of its largest column after its job is done.
    const ptr = exports.cesium_runtime_alloc(bytes) >>> 0;
    if (ptr === 0) {
      throw new RangeError(
        `cesium-runtime:scale: no memory for ${values.length} values`,
      );
    }
    try {
      // Views after the allocation: it may have grown the memory.
      new Float32Array(exports.memory.buffer, ptr, values.length).set(values);
      const status = exports.cesium_runtime_scale_f32(
        ptr,
        values.length,
        factor,
      );
      if (status !== STATUS_OK) {
        throw new Error(`cesium-runtime:scale: the job failed (${status})`);
      }
      values.set(new Float32Array(exports.memory.buffer, ptr, values.length));
    } finally {
      exports.cesium_runtime_free(ptr, bytes);
    }
  }
  return {
    result: { values, version: VERSION },
    transfer: [values.buffer],
  };
}
