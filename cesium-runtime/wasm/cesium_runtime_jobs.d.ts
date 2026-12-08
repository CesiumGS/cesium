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
  | typeof TIME_EVALUATE_JOB
  | typeof SHAPE_LABELS_JOB
  | typeof GLYPH_TABLE_JOB;

/**
 * Text shaping, label candidates and line windows. Provisional, as is the
 * glyph table's name: CS-1328 (the collision stage's specification and data
 * layouts) and the stage catalog, build item 1 in
 * docs/design/styling-pipeline.md (section 12), reshape both as the styling
 * pipeline's stages.
 */
export declare const SHAPE_LABELS_JOB: "cesium-runtime:shape-labels";

/** A font's outlines as a glyph table. Provisional (see `SHAPE_LABELS_JOB`). */
export declare const GLYPH_TABLE_JOB: "cesium-runtime:glyph-table";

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
 * What `cesium-runtime:shape-labels` takes: one row per label unless said.
 * Every column but `font` is transferred in.
 */
export interface ShapeLabelsPayload {
  /** The font file's bytes (TrueType or OpenType); copied, never transferred, so one font serves many jobs. */
  readonly font: Uint8Array;
  /** All the labels' text, UTF-8, back to back. */
  readonly text: Uint8Array;
  /** `n + 1` byte offsets into `text`. */
  readonly textOffsets: Uint32Array;
  /** Three per label: x, y and z, passed through. */
  readonly anchors: Float64Array;
  /** Each label's feature key, passed through. */
  readonly featureKeys: Uint32Array;
  /** Each label's size, in pixels. */
  readonly sizes: Float32Array;
  /** The largest size, in pixels, each label may show at. */
  readonly maxSizes: Float32Array;
  /** Each label's placement: 0 point (eight candidates), 1 centered, 2 along a line. */
  readonly placements: Uint32Array;
  /** `n + 1` offsets, in vertices, into `line`. */
  readonly lineOffsets: Uint32Array;
  /** Two per vertex: x and y, in the line's units. */
  readonly line: Float64Array;
  /** Each line label's anchor, as a distance along its line, in the line's units. */
  readonly anchorDistances: Float64Array;
  /** The line's units in one pixel at the tile's level. Half of it is the window's tolerance. */
  readonly unitsPerPixel: number;
  /** The space, in em, between a point label and its anchor. */
  readonly padding: number;
}

/**
 * What it answers: columns over one transferred buffer. Lengths in em are at
 * size 1, so a viewer multiplies by a label's size in pixels.
 */
export interface ShapeLabelsResult {
  /** `n + 1`: label `i`'s glyphs are rows `glyphOffsets[i]` to `glyphOffsets[i + 1]`. */
  readonly glyphOffsets: Uint32Array;
  /** Per glyph: its row in the glyph table. */
  readonly glyphId: Uint32Array;
  /** Two per glyph: its x and y from the run's origin (the left end of the baseline), in em. */
  readonly glyphOffset: Float32Array;
  /** Per glyph: its advance, in em. */
  readonly glyphAdvance: Float32Array;
  /** Three per label: the run's width, then the line's ascent and descent, in em. */
  readonly extent: Float32Array;
  /** Per label: how many of its eight candidate slots are used. */
  readonly candidateCount: Uint32Array;
  /** Eight pairs per label: where the run's origin goes relative to the anchor, in em, most preferred first. */
  readonly candidates: Float32Array;
  /** Per label: bit 0 has a window, 1 the window is coarse, 2 no glyphs, 3 the line is shorter than the label, 4 the line has no length. */
  readonly flags: Uint32Array;
  /** Per label: how many of its sixteen window vertices are used. */
  readonly windowCount: Uint32Array;
  /** Sixteen pairs per label: the window's vertices relative to the anchor on the line, in the line's units. The unused slots repeat the last one. */
  readonly window: Float32Array;
  /** Per label: the distance along the window to the anchor's nearest point on it. */
  readonly windowAnchorDistance: Float32Array;
  /** Per label: how far the window may stray from the line. */
  readonly windowError: Float32Array;
  /** The input's anchors, keys, sizes and anchor distances, passed through. */
  readonly anchors: Float64Array;
  readonly featureKeys: Uint32Array;
  readonly sizes: Float32Array;
  readonly anchorDistances: Float64Array;
  /** The package version that ran it. */
  readonly version: string;
}

/** What `cesium-runtime:glyph-table` answers: a font's outlines, one row per glyph. */
export interface GlyphTableResult {
  /** `glyphs + 1`: glyph `g`'s curves are rows `curveOffsets[g]` to `curveOffsets[g + 1]` of `curves`. */
  readonly curveOffsets: Uint32Array;
  /** Six per curve: the x and y of a quadratic's start, control and end points, in em, y up. */
  readonly curves: Float32Array;
  /** Per glyph: its advance, in em, as the font states it. */
  readonly advances: Float32Array;
  /** Four per glyph: x min, y min, x max, y max of its control points; zeros for an empty glyph. */
  readonly bounds: Float32Array;
  /** The package version that ran it. */
  readonly version: string;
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
 * WebAssembly module goes through `context.fetch`, which the host provides,
 * and its compile through `context.wasmModule` when the host shares one.
 */
export default function run(
  payload: Readonly<Record<string, unknown>>,
  context?: {
    readonly signal?: AbortSignal;
    readonly fetch?: (url: string) => Promise<Response>;
    /**
     * The module compiled once for the host's whole pool (CS-2004): given
     * the module's URL and the function that fetches and compiles it, the
     * host's one compiled module. Without it, each job type on each worker
     * compiles its own.
     */
    readonly wasmModule?: (
      url: string,
      compile: () => Promise<WebAssembly.Module>,
    ) => Promise<WebAssembly.Module>;
  },
): Promise<{
  result:
    | ScaleResult
    | SourceStep
    | SourceTileNeeds
    | SourceDecoded
    | TilesetDecoded
    | TimeValues
    | ShapeLabelsResult
    | GlyphTableResult;
  transfer: ArrayBuffer[];
}>;
