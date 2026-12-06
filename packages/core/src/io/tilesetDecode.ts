// A tileset JSON's parse, off the page (CS-1437, the owner's CS-1436 B): the
// runtime's 3D Tiles decoder parses and flattens it in a job on the pool's
// workers (`cesium-runtime:tileset-decode`), and only the tile table comes
// back, one transferred buffer of typed columns and a string table. The
// page reads the table (`streaming/tileTable.ts`) in the job's apply step,
// and builds its tiles from it a run of rows at a time.
//
// The job type is the runtime's job types' module, loaded by URL into every
// worker as the styling runtime's is (`stylingRuntime.ts`), with the job
// type named in the URL: the same module and WebAssembly files, the same
// pinned version.
import type { Job } from "./Jobs.ts";
import {
  type StylingRuntimeModules,
  stylingJobTypesUrl,
  stylingRuntimeModules,
} from "./stylingRuntime.ts";
import type { WorkerPool } from "./WorkerPool.ts";

/** The runtime's job type that flattens tileset JSON into a tile table. */
export const TILESET_DECODE_JOB = "cesium-runtime:tileset-decode";

/**
 * The query parameter of the job types' URL that names the job type an
 * instance runs (the job types' module reads it; test/tileTable.test.ts
 * checks the two agree).
 */
const JOB_PARAM = "cesium-runtime-job";

/** The job types' URL for `tileset-decode`, the WebAssembly module's pinned in it. */
export function tilesetJobTypesUrl(modules: StylingRuntimeModules): string {
  const url = new URL(stylingJobTypesUrl(modules));
  url.searchParams.set(JOB_PARAM, TILESET_DECODE_JOB);
  return url.href;
}

/** What `tileset-decode` answers. */
export interface TilesetDecoded {
  /** The tile table, transferred. */
  readonly table: ArrayBuffer;
  /** The package version that ran it. */
  readonly version: string;
}

/** How a tileset JSON's decode runs. */
export interface TilesetDecodeOptions<A> {
  /** Aborting it cancels the job wherever it is. */
  readonly signal?: AbortSignal | undefined;
  /** Lower runs sooner (`JobSpec.priority`): a tile's request priority. */
  readonly priority?: number | (() => number) | undefined;
  /**
   * The main-thread step, in the engine's apply phase: what reads the
   * table. The job resolves with what it returns.
   */
  readonly apply: (table: ArrayBuffer) => A;
}

/**
 * Submits tileset JSON's bytes (`json`, transferred: detached here once
 * posted) to be flattened on a worker. The job type loads into the pool's
 * workers on first use.
 */
export function decodeTilesetJson<A>(
  pool: Pick<WorkerPool, "loadDecoder" | "submit">,
  json: ArrayBuffer,
  options: TilesetDecodeOptions<A>,
  modules: StylingRuntimeModules = stylingRuntimeModules(),
): Job<A> {
  if (
    typeof SharedArrayBuffer !== "undefined" &&
    (json as unknown) instanceof SharedArrayBuffer
  ) {
    throw new TypeError(
      "decodeTilesetJson: the runtime's jobs take transferred buffers, not shared memory.",
    );
  }
  pool.loadDecoder(TILESET_DECODE_JOB, tilesetJobTypesUrl(modules));
  return pool.submit<TilesetDecoded, A>({
    type: TILESET_DECODE_JOB,
    payload: { json },
    transfer: (payload) => [payload.json as ArrayBuffer],
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.priority !== undefined ? { priority: options.priority } : {}),
    apply: (result) => options.apply(result.table),
  });
}
