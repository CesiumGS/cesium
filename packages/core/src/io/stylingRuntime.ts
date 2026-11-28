// The styling runtime's job types on the pool's workers (CS-1324,
// docs/design/styling-runtime.md, section 6). The runtime is Rust in
// cesium-runtime/, and 2.0 uses only its built WebAssembly package,
// `@cesium/runtime-wasm`, at the version pinned below and in
// packages/core/package.json. Its job types are a module loaded by URL into
// every worker (`WorkerPool.loadDecoder`); each job is a pure function of its
// payload, with its columns transferred in and out, so no shared memory is
// required. Both files are assets: the build copies them beside the
// library's modules. Each worker imports the job types' module when the pool
// first calls `stylingRuntime()`; the WebAssembly module is fetched, through
// the page's provider, and instantiated by a worker's first job.
//
// The WebAssembly module's URL is pinned when the job types load, in the
// job types' own URL (`stylingJobTypesUrl`), and not in a payload, so no job
// can name another module.
import jobsUrl from "@cesium/runtime-wasm/cesium_runtime_jobs.js?url";
import wasmUrl from "@cesium/runtime-wasm/cesium_runtime.wasm?url";
import type { Job } from "./Jobs.ts";
import type { WorkerPool } from "./WorkerPool.ts";

/**
 * The runtime's package version 2.0 runs: `@cesium/runtime-wasm`'s, which
 * is cesium-runtime/'s Cargo workspace's. A test checks the three agree.
 */
export const STYLING_RUNTIME_VERSION = "0.1.0";

/** The trivial job: a single-precision column multiplied by a factor. */
export const STYLING_SCALE_JOB = "cesium-runtime:scale";

/**
 * The query parameter of the job types' URL that carries the WebAssembly
 * module's URL. The job types' module reads it (its `jobTypesUrl` writes
 * it); test/stylingRuntime.test.ts checks the two agree.
 */
const WASM_PARAM = "cesium-runtime-wasm";

/**
 * The job types' URL with the WebAssembly module's pinned in it: what a
 * worker imports, and the only place a worker learns the module's URL.
 */
export function stylingJobTypesUrl(modules: StylingRuntimeModules): string {
  const url = new URL(String(modules.jobs));
  url.searchParams.set(WASM_PARAM, String(modules.wasm));
  return url.href;
}

/** Where the runtime's job types and its WebAssembly module are. */
export interface StylingRuntimeModules {
  /** The job types' module (`cesium_runtime_jobs.js`). */
  readonly jobs: string | URL;
  /** The WebAssembly module (`cesium_runtime.wasm`). */
  readonly wasm: string | URL;
}

/** What `cesium-runtime:scale` answers. */
export interface StylingScaleResult {
  /** The column, scaled, in the buffer that came back. */
  readonly values: Float32Array;
  /** The package version that ran it. */
  readonly version: string;
}

/** The package's files, as this build ships them. */
export function stylingRuntimeModules(): StylingRuntimeModules {
  return {
    jobs: new URL(jobsUrl, import.meta.url),
    wasm: new URL(wasmUrl, import.meta.url),
  };
}

/**
 * The styling runtime on a worker pool: its job types load into every
 * worker when this is made (`WorkerPool.stylingRuntime()`), and each job
 * runs on one of them. Not public API (no entry point exports it), but its
 * declaration is published: `WorkerPool.stylingRuntime()`'s names it, and
 * the declaration build strips members that carry the internal tag.
 */
export class StylingRuntime {
  private readonly pool: Pick<WorkerPool, "loadDecoder" | "submit">;

  constructor(
    pool: Pick<WorkerPool, "loadDecoder" | "submit">,
    modules: StylingRuntimeModules = stylingRuntimeModules(),
  ) {
    this.pool = pool;
    pool.loadDecoder(STYLING_SCALE_JOB, stylingJobTypesUrl(modules));
  }

  /**
   * Multiplies `values` by `factor` in the runtime's WebAssembly, on a
   * worker: the trivial job that proves the path. `values`' buffer is
   * transferred, so it is detached here once the job is posted, and the
   * answer comes back in it. Shared memory is refused: the runtime's jobs
   * never require it.
   */
  scale(
    values: Float32Array,
    factor: number,
    signal?: AbortSignal,
  ): Job<StylingScaleResult> {
    if (
      typeof SharedArrayBuffer !== "undefined" &&
      values.buffer instanceof SharedArrayBuffer
    ) {
      throw new TypeError(
        "StylingRuntime.scale: the runtime's jobs take transferred buffers, not shared memory.",
      );
    }
    return this.pool.submit<StylingScaleResult>({
      type: STYLING_SCALE_JOB,
      payload: { values, factor },
      transfer: (payload) => [(payload.values as Float32Array).buffer],
      ...(signal ? { signal } : {}),
    });
  }
}
