/** The package's version: the WebAssembly module's must be this one. */
export declare const VERSION: string;

/** The trivial job's type: a single-precision column multiplied by a factor. */
export declare const SCALE_JOB: "cesium-runtime:scale";

/**
 * This module's URL with the WebAssembly module's pinned in it: what a
 * viewer passes to its pool's `loadDecoder`. A job's payload can't name
 * another module.
 */
export declare function jobTypesUrl(
  jobsUrl: string | URL,
  wasmUrl: string | URL,
): string;

/** What `cesium-runtime:scale` takes: a transferred column and a factor. */
export interface ScalePayload {
  readonly values: Float32Array;
  readonly factor: number;
}

/** What it answers: the column, scaled in the same buffer, and the version that ran it. */
export interface ScaleResult {
  readonly values: Float32Array;
  readonly version: string;
}

/**
 * Runs `cesium-runtime:scale` on a worker; the answer's buffer is
 * transferred back. Its request for the WebAssembly module goes through
 * `context.fetch`, which the host provides.
 */
export default function scale(
  payload: Readonly<Record<string, unknown>>,
  context?: {
    readonly signal?: AbortSignal;
    readonly fetch?: (url: string) => Promise<Response>;
  },
): Promise<{ result: ScaleResult; transfer: ArrayBuffer[] }>;
