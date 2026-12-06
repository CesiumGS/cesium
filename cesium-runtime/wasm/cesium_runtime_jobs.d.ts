/** The package's version: the WebAssembly module's must be this one. */
export declare const VERSION: string;

/** The trivial job's type: a single-precision column multiplied by a factor. */
export declare const SCALE_JOB: "cesium-runtime:scale";

/** Opens a source: its kind and options in, its first step out. */
export declare const SOURCE_OPEN_JOB: "cesium-runtime:source-open";
/** Feeds a need's bytes to a source: its state and the bytes in, the next step out. */
export declare const SOURCE_FEED_JOB: "cesium-runtime:source-feed";
/**
 * A tile's needs: the source's index and the tile's key in, its needs out;
 * with a `state` when the index has to grow first. No needs: the source has
 * no such tile.
 */
export declare const SOURCE_TILE_JOB: "cesium-runtime:source-tile";
/** Decodes a tile: the index, the key and its needs' bytes in, a decoded tile out. */
export declare const SOURCE_DECODE_JOB: "cesium-runtime:source-decode";
/** Flattens tileset JSON: its bytes in, a tile table out (crates/tiles/README.md). */
export declare const TILESET_DECODE_JOB: "cesium-runtime:tileset-decode";
/**
 * A worker keeps its WebAssembly instance after a job while the module's
 * memory is at most this many bytes (64 MiB); past it, the next job makes a
 * fresh instance from the compiled module, and the memory goes back.
 */
export declare const KEEP_MEMORY_BYTES: number;
/** Evaluates a time side channel: the channel and a time (TT) in, columns out. */
export declare const TIME_EVALUATE_JOB: "cesium-runtime:time-evaluate";

/** Every job type these job types run. */
export type JobType =
  | typeof SCALE_JOB
  | typeof SOURCE_OPEN_JOB
  | typeof SOURCE_FEED_JOB
  | typeof SOURCE_TILE_JOB
  | typeof SOURCE_DECODE_JOB
  | typeof TILESET_DECODE_JOB
  | typeof TIME_EVALUATE_JOB;

/**
 * This module's URL with the WebAssembly module's pinned in it, and the job
 * type the instance runs (the scale job when left out): what a viewer
 * passes to its pool's `loadDecoder`, once per job type. A job's payload
 * can't name another module or another job type.
 */
export declare function jobTypesUrl(
  jobsUrl: string | URL,
  wasmUrl: string | URL,
  job?: JobType,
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

/** A tile's key in its source's tiling scheme. */
export interface TileKey {
  readonly level: number;
  readonly x: number;
  readonly y: number;
}

/**
 * Bytes a source needs the host to fetch. `resource` is the index of a
 * resource the host named when it opened the source (0: the source itself);
 * the host makes the request, with its own credentials.
 */
export type Need =
  | { readonly kind: "whole"; readonly resource: number }
  | {
      readonly kind: "range";
      readonly resource: number;
      readonly start: number;
      readonly length: number;
    }
  | { readonly kind: "tile"; readonly resource: number; readonly key: TileKey };

/** What `source-open` takes. `options` is the reader's own form; none for the test archive. */
export interface SourceOpenPayload {
  readonly kind: string;
  readonly options?: Uint8Array;
}

/** What `source-feed` takes: the last step's state, which need, and its bytes. */
export interface SourceFeedPayload {
  readonly kind: string;
  readonly state: Uint8Array | ArrayBuffer;
  readonly need: number;
  readonly bytes: Uint8Array | ArrayBuffer;
}

/** What `source-tile` takes. */
export interface SourceTilePayload {
  readonly kind: string;
  readonly index: Uint8Array | ArrayBuffer;
  readonly key: TileKey;
}

/** What `source-decode` takes: each of the tile's needs' bytes, in order. */
export interface SourceDecodePayload {
  readonly kind: string;
  readonly index: Uint8Array | ArrayBuffer;
  readonly key: TileKey;
  readonly parts: readonly (Uint8Array | ArrayBuffer)[];
}

/**
 * What `source-open` and `source-feed` answer: needs and the state to feed
 * back with their bytes, or, once open, the source's index. The host holds
 * either and passes it back.
 */
export type SourceStep =
  | {
      readonly ready: false;
      readonly needs: readonly Need[];
      readonly state: ArrayBuffer;
      readonly version: string;
    }
  | {
      readonly ready: true;
      readonly needs: readonly [];
      readonly index: ArrayBuffer;
      readonly version: string;
    };

/**
 * What `source-tile` answers. With `state`, the index has to grow first (a
 * PMTiles leaf directory): fetch the needs and feed them with the state, as
 * after `source-open`, until the feed answers ready with the new index; then
 * ask for the tile again with it. A tile takes at most 3 such rounds (a
 * PMTiles archive's three levels of leaves), when each ask uses the index
 * this tile's last feed answered; a host may refuse a fourth. Without `state`, the
 * tile's own needs; none when the source has no such tile, which decodes
 * with no parts as an empty tile.
 */
export interface SourceTileNeeds {
  readonly needs: readonly Need[];
  readonly state?: ArrayBuffer;
  readonly version: string;
}

/** What `source-decode` answers: the decoded tile, copied out once and transferred. */
export interface SourceDecoded {
  /** Read it with `readDecodedTile` (cesium_runtime_tile.js). */
  readonly tile: ArrayBuffer;
  readonly version: string;
}

/** What `tileset-decode` takes: tileset JSON's bytes, as fetched. */
export interface TilesetDecodePayload {
  readonly json: Uint8Array | ArrayBuffer | ArrayBufferView;
}

/** What `tileset-decode` answers: the tile table, copied out once and transferred. */
export interface TilesetDecoded {
  /** The tile table (crates/tiles/README.md): typed arrays read it in place. */
  readonly table: ArrayBuffer;
  readonly version: string;
}

/**
 * What `time-evaluate` takes: a time side channel (`CRTC`, as a reader in
 * the runtime writes it) and the time to evaluate it at, TT seconds past
 * J2000 (as `@cesium/time`'s `Instant.tt`).
 */
export interface TimeEvaluatePayload {
  readonly channel: Uint8Array | ArrayBuffer;
  readonly tt: number;
}

/** One property's columns: a value per object, and why a row has none. */
export interface TimeProperty {
  readonly name: string;
  readonly kind: "plain" | "unit-quaternion";
  readonly components: number;
  /** `objects * components` values, object by object; NaN where a row has none. */
  readonly values: Float64Array;
  /**
   * A status per object: 0 a value; 1 no interval holds the time; 2 before
   * the samples; 3 after them; 4 too few samples; 5 an inertial reference
   * frame, refused until CS-1828; 6 the time is NaN or infinite.
   */
  readonly status: Uint8Array;
}

/** What `time-evaluate` answers: views over one transferred buffer. */
export interface TimeValues {
  readonly tt: number;
  readonly objects: number;
  /** 1 where the object is available at the time, 0 where it isn't. */
  readonly available: Uint8Array;
  readonly properties: readonly TimeProperty[];
  readonly version: string;
}

/**
 * Runs one job of the type this instance was loaded for (`jobTypesUrl`) on
 * a worker; buffers in the answer are transferred back. Its request for the
 * WebAssembly module goes through `context.fetch`, which the host provides.
 */
export default function run(
  payload: Readonly<Record<string, unknown>>,
  context?: {
    readonly signal?: AbortSignal;
    readonly fetch?: (url: string) => Promise<Response>;
  },
): Promise<{
  result:
    | ScaleResult
    | SourceStep
    | SourceTileNeeds
    | SourceDecoded
    | TilesetDecoded
    | TimeValues;
  transfer: ArrayBuffer[];
}>;
