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
 * Text shaping, label candidates and line windows (CS-1326). Provisional, as
 * is the glyph table's job: CS-1328 (the collision stage's specification and
 * data layouts) and the stage catalog, build item 1 in
 * docs/design/styling-pipeline.md (section 12), reshape both as the styling
 * pipeline's stages.
 */
export const STYLING_SHAPE_LABELS_JOB = "cesium-runtime:shape-labels";

/** A font's outlines as a glyph table (CS-1326). Provisional (see above). */
export const STYLING_GLYPH_TABLE_JOB = "cesium-runtime:glyph-table";

/** The query parameter that says which job type a module instance runs. */
const JOB_PARAM = "cesium-runtime-job";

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
export function stylingJobTypesUrl(
  modules: StylingRuntimeModules,
  jobType: string = STYLING_SCALE_JOB,
): string {
  const url = new URL(String(modules.jobs));
  url.searchParams.set(WASM_PARAM, String(modules.wasm));
  // The trivial job is what a URL names by default, so its URL stays as it was.
  if (jobType !== STYLING_SCALE_JOB) {
    url.searchParams.set(JOB_PARAM, jobType);
  }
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

/**
 * What `cesium-runtime:shape-labels` takes: one row per label unless said.
 * Every column but `font` is transferred, so it is detached here once the
 * job is posted.
 */
export interface StylingShapeLabelsInput {
  /** The font file's bytes (TrueType or OpenType). Copied, never transferred, so one font serves many jobs; not shared memory. */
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
 * What it answers: plain columns over one transferred buffer, in em at size 1
 * where a length depends on the font (a viewer multiplies by a label's size
 * in pixels). Nothing in it is specific to a renderer.
 */
export interface StylingShapeLabelsResult {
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
  /** Sixteen pairs per label: the window's vertices relative to the anchor on the line, in the line's units; unused slots repeat the last one. */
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
export interface StylingGlyphTableResult {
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
  private readonly modules: StylingRuntimeModules;
  /** The text jobs load into the workers when first used, not before. */
  private textLoaded = false;

  constructor(
    pool: Pick<WorkerPool, "loadDecoder" | "submit">,
    modules: StylingRuntimeModules = stylingRuntimeModules(),
  ) {
    this.pool = pool;
    this.modules = modules;
    pool.loadDecoder(STYLING_SCALE_JOB, stylingJobTypesUrl(modules));
  }

  /** Loads the text jobs' modules into the pool's workers, once. */
  private loadText(): void {
    if (!this.textLoaded) {
      this.textLoaded = true;
      for (const type of [STYLING_SHAPE_LABELS_JOB, STYLING_GLYPH_TABLE_JOB]) {
        this.pool.loadDecoder(type, stylingJobTypesUrl(this.modules, type));
      }
    }
  }

  /**
   * Shapes each label's text with the font, and writes its candidate
   * positions and, for a label along a line, its window of up to 16
   * simplified vertices (CS-1326): text shaping and candidates, on the CPU
   * (CS-1137). The columns but `font` are transferred. The answer is plain
   * columns, with nothing specific to a renderer.
   */
  shapeLabels(
    input: StylingShapeLabelsInput,
    signal?: AbortSignal,
  ): Job<StylingShapeLabelsResult> {
    this.loadText();
    const { font, ...columns } = input;
    refuseShared([font], "shapeLabels");
    const buffers = refuseShared(Object.values(columns), "shapeLabels");
    return this.pool.submit<StylingShapeLabelsResult>({
      type: STYLING_SHAPE_LABELS_JOB,
      payload: { font: fontCopy(font, buffers), ...columns },
      transfer: () => buffers,
      ...(signal ? { signal } : {}),
    });
  }

  /**
   * A font's glyph outlines as the table the drawing side reads: one row per
   * glyph, each outline a run of quadratic curves in em (CS-1326). `font` is
   * copied, not transferred.
   */
  glyphTable(
    font: Uint8Array,
    signal?: AbortSignal,
  ): Job<StylingGlyphTableResult> {
    this.loadText();
    refuseShared([font], "glyphTable");
    return this.pool.submit<StylingGlyphTableResult>({
      type: STYLING_GLYPH_TABLE_JOB,
      payload: { font: fontCopy(font, []) },
      transfer: () => [],
      ...(signal ? { signal } : {}),
    });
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

/**
 * The font as the job's payload carries it: copied, never transferred, so
 * the caller's stays whole for the next job. Posting copies a view's whole
 * buffer, so a font that is part of a larger buffer, or shares one with a
 * column that is transferred (which would detach it), is first copied to
 * exactly its own bytes, once.
 */
function fontCopy(
  font: Uint8Array,
  transferred: readonly ArrayBuffer[],
): Uint8Array {
  const whole =
    font.byteOffset === 0 && font.byteLength === font.buffer.byteLength;
  return whole && !transferred.includes(font.buffer as ArrayBuffer)
    ? font
    : font.slice();
}

/**
 * The buffers of a job's columns, for transfer. Shared memory is refused: the
 * runtime's jobs never require it. Numbers pass over.
 */
function refuseShared(
  columns: readonly unknown[],
  what: string,
): ArrayBuffer[] {
  const buffers: ArrayBuffer[] = [];
  for (const column of columns) {
    if (!ArrayBuffer.isView(column)) {
      continue;
    }
    if (
      typeof SharedArrayBuffer !== "undefined" &&
      column.buffer instanceof SharedArrayBuffer
    ) {
      throw new TypeError(
        `StylingRuntime.${what}: the runtime's jobs take transferred buffers, not shared memory.`,
      );
    }
    if (!buffers.includes(column.buffer as ArrayBuffer)) {
      buffers.push(column.buffer as ArrayBuffer);
    }
  }
  return buffers;
}
