/**
 * The content-source seam's schema table (CS-1188,
 * docs/design/trust-boundary.md): what each `SourceHost` inlet takes, for
 * the trust boundary (`../boundary/`) to copy in. A source is trusted code
 * (CS-1187 A); these schemas give it snapshot semantics, bounded work per
 * call and engine-made text. What a schema can't say (that lengths agree)
 * the inlet's body checks on the copy.
 */
import {
  ABORT_SIGNAL,
  s,
  type Parameter,
  type Schema,
} from "../boundary/schema.ts";
import { DEFAULT_OPS } from "./editing.ts";
import { isDecoded } from "./models.ts";

/** Most rows one batch holds: its feature IDs are allocated by its count. */
export const MAX_ROWS = 1 << 22;
/** Most numbers one array of a batch, a sample push or an image holds. */
export const MAX_VALUES = 1 << 28;
/** Most columns, properties or readings by name in one record. */
export const MAX_COLUMNS = 4096;
/** Most credits one batch or image carries. */
export const MAX_CREDITS = 256;
/** Most keys one invalidation names: past it, an invalidation of everything does the same. */
export const MAX_INVALIDATION_KEYS = 10_000;
/** Most samples one push carries. */
export const MAX_SAMPLES = 1 << 24;
/** Most characters of an invalidation's `version`: a tag, an ETag or a time, never a payload. */
export const MAX_VERSION_LENGTH = 256;
/**
 * Most bytes of typed arrays one batch copies at `put`, every array
 * together, one handed over twice charged twice: a batch of `MAX_ROWS`
 * rows' positions (96 MiB) with a score of float64 columns fits. The
 * per-array bounds above can't add up past it, however a batch aliases
 * one buffer (CS-1188's fix round 1).
 */
export const MAX_BATCH_BYTES = 256 * 1024 * 1024;
/** Most bytes one image's pixels copy at `put`: an RGBA image of 8192 × 8192. */
export const MAX_IMAGE_BYTES = 256 * 1024 * 1024;
/** Most bytes one push's samples copy: `MAX_SAMPLES` times with positions and a few readings fit at a quarter of it. */
export const MAX_PUSH_BYTES = 256 * 1024 * 1024;
/** Most bytes one job's payload copies, typed arrays and buffers together. */
export const MAX_JOB_BYTES = 256 * 1024 * 1024;
/** How deep a change set's property value nests (`checkChangeSet` refuses past 32 levels below it). */
const PLAIN_DEPTH = 33;
/** How deep a job's payload nests. */
const PAYLOAD_DEPTH = 32;

const KEY = s.string();
const FINITE = s.number({ finite: true });
const SIZE = s.number({ finite: true, min: 0 });
const float64s = (max: number) => s.typedArray(["Float64Array"], max);
const uint32s = (max: number) => s.typedArray(["Uint32Array"], max);

const CREDITS = s.array(
  s.record({ html: s.string() }, { collapsible: s.boolean() }),
  MAX_CREDITS,
);

/** A column of rows (`PropertyColumn`). */
const COLUMN = s.oneOf(
  s.typedArray(
    [
      "Float64Array",
      "Float32Array",
      "Int32Array",
      "Uint32Array",
      "Uint16Array",
      "Uint8Array",
    ],
    MAX_ROWS,
  ),
  s.array(s.oneOf(s.string(), s.null()), MAX_ROWS),
);
const COLUMNS = s.dictionary(COLUMN, MAX_COLUMNS);
const NAMES = s.array(s.oneOf(s.string(), s.undefined()), MAX_ROWS);
const COUNT = s.number({ integer: true, min: 0, max: MAX_ROWS });

/** `FeatureBatch`. */
export const FEATURE_BATCH: Schema = s.record(
  {
    key: s.string({ nonEmpty: true }),
    geometry: s.string({ values: ["point", "line", "polygon", "label"] }),
    crs: s.string({ nonEmpty: true }),
    count: COUNT,
    positions: float64s(MAX_VALUES),
  },
  {
    offsets: uint32s(MAX_ROWS + 1),
    holes: s.array(s.oneOf(uint32s(MAX_VALUES), s.undefined()), MAX_ROWS),
    text: s.array(s.string(), MAX_ROWS),
    properties: COLUMNS,
    clamp: s.string({ values: ["none", "terrain", "all"] }),
    credits: CREDITS,
    names: NAMES,
  },
);

/** `PointBatch`. */
export const POINT_BATCH: Schema = s.record(
  {
    key: s.string({ nonEmpty: true }),
    crs: s.string({ nonEmpty: true }),
    count: COUNT,
    positions: float64s(MAX_VALUES),
  },
  { properties: COLUMNS, credits: CREDITS, names: NAMES },
);

/** `CustomRows`. */
export const CUSTOM_ROWS: Schema = s.record(
  { key: s.string({ nonEmpty: true }), count: COUNT, columns: COLUMNS },
  { credits: CREDITS, names: NAMES },
);

/** `RasterImage`: its footprint's two forms in one record, which form it is checked on the copy. */
export const RASTER_IMAGE: Schema = s.record(
  {
    key: s.string({ nonEmpty: true }),
    footprint: s.record(
      {},
      {
        scheme: s.string(),
        level: FINITE,
        x: FINITE,
        y: FINITE,
        crs: s.string(),
        box: s.array(FINITE, 4),
      },
    ),
    width: s.number({ integer: true, min: 1, max: 1 << 16 }),
    height: s.number({ integer: true, min: 1, max: 1 << 16 }),
    pixels: s.tagged("format", {
      rgba8: s.record({
        format: s.literal("rgba8"),
        data: s.typedArray(["Uint8Array"], MAX_VALUES),
      }),
      encoded: s.record({
        format: s.literal("encoded"),
        mediaType: s.string(),
        data: s.typedArray(["Uint8Array"], MAX_VALUES),
      }),
    }),
  },
  { time: FINITE, credits: CREDITS },
);

/** `SourceExtent`: a triple's length is checked on the copy. */
const TRIPLE = s.array(FINITE, 3);
const EXTENT = s.record(
  {},
  {
    region: s.record(
      { west: FINITE, south: FINITE, east: FINITE, north: FINITE },
      { minimumHeight: FINITE, maximumHeight: FINITE },
    ),
    box: s.record({ crs: s.string(), min: TRIPLE, max: TRIPLE }),
    time: s.record({ start: FINITE, stop: FINITE }),
    frame: s.string(),
  },
);

// A change set (`ChangeSet`): its structure here, its rules (non-empty
// strings, IDs in range, numbers JSON carries) by `checkChangeSet` on the copy.
const PLAIN = s.plain(PLAIN_DEPTH);
const PROPERTIES = s.dictionary(PLAIN, MAX_COLUMNS);
const GEOMETRY = s.record({
  crs: s.string(),
  type: s.string(),
  coordinates: PLAIN,
});
const FEATURE = s.record({}, { properties: PROPERTIES, geometry: GEOMETRY });
const ID = s.bigint();
const OVERWRITE = s.literal(true);
const OP = s.tagged("op", {
  insert: s.record(
    { op: s.literal("insert"), key: KEY, feature: FEATURE },
    { id: ID },
  ),
  update: s.record(
    { op: s.literal("update"), key: KEY, patch: FEATURE },
    { id: ID, base: s.string(), before: FEATURE, overwrite: OVERWRITE },
  ),
  delete: s.record(
    { op: s.literal("delete"), key: KEY },
    { id: ID, base: s.string(), before: FEATURE, overwrite: OVERWRITE },
  ),
});
const CHANGE_SET = s.record(
  { id: s.string(), source: s.string(), ops: s.array(OP, DEFAULT_OPS) },
  {
    base: s.string(),
    meta: s.record(
      {},
      { author: s.string(), time: s.string(), note: s.string() },
    ),
  },
);

/** A push (`SourceChange`): tagged by `kind`, open, so a kind it doesn't know is `UNKNOWN`. */
export const PUSH: Schema = s.tagged(
  "kind",
  {
    invalidate: s.record(
      { kind: s.literal("invalidate") },
      {
        keys: s.array(KEY, MAX_INVALIDATION_KEYS),
        region: EXTENT,
        version: s.string({ max: MAX_VERSION_LENGTH }),
      },
    ),
    features: s.record({ kind: s.literal("features"), changes: CHANGE_SET }),
    samples: s.record({
      kind: s.literal("samples"),
      samples: s.record(
        { times: float64s(MAX_SAMPLES), names: s.array(KEY, MAX_SAMPLES) },
        {
          positions: float64s(MAX_SAMPLES * 3),
          values: s.dictionary(float64s(MAX_SAMPLES), MAX_COLUMNS),
        },
      ),
    }),
  },
  { open: true },
);

/** `Want`. */
export const WANT: Schema = s.record({
  key: KEY,
  class: s.string({ values: ["now", "refine", "prefetch"] }),
  benefit: SIZE,
  cost: s.record({ bytes: SIZE }, { decodeMs: SIZE }),
  origin: s.string({ nonEmpty: true }),
});

/**
 * `ModelBatch` (CS-556): its key, matrix and options copied. Its asset is
 * kept by reference, as a brand: one the engine's own kind's decode job
 * made (`markDecoded`), whose size the parser's budget bounded, so no
 * schema of `GltfAsset`'s (with its images, which no copy can clone) reads it.
 */
export const MODEL_BATCH: Schema = s.record(
  {
    key: s.string({ nonEmpty: true }),
    asset: s.brand("an asset the engine's decoder made", isDecoded),
  },
  {
    // A matrix's length of 16 is checked on the copy (`ContentModels.put`).
    matrix: s.oneOf(float64s(16), s.array(FINITE, 16)),
    axes: s.string({ values: ["gltf", "3d-tiles", "3d-tiles-x-up", "none"] }),
    colorTransfer: s.string({ values: ["srgb", "gamma2.2"] }),
  },
);

/** `SourceJobSpec`: its payload copied, buffers included; its callbacks are code. */
export const JOB_SPEC: Schema = s.record(
  { type: s.string() },
  {
    payload: s.dictionary(s.structured(PAYLOAD_DEPTH), MAX_COLUMNS),
    transfer: s.function(),
    priority: s.oneOf(FINITE, s.function()),
    // Kept by reference and read later by the pool, as functions are
    // called later: a stated exception to reading once (ABORT_SIGNAL).
    signal: ABORT_SIGNAL,
    apply: s.function(),
    discard: s.function(),
    io: s.boolean(),
  },
);

const WRITE = s.record(
  {
    update: s.boolean(),
    insert: s.boolean(),
    delete: s.boolean(),
    versioned: s.oneOf(
      s.literal("feature"),
      s.literal("source"),
      s.literal(false),
    ),
    transactions: s.boolean(),
    live: s.boolean(),
    merges: s.boolean(),
    deferred: s.boolean(),
  },
  {
    editable: s.record(
      { geometry: s.boolean() },
      { properties: s.array(s.string(), MAX_COLUMNS) },
    ),
  },
);

/** `SourceCapabilities`, read once at open. */
export const CAPABILITIES: Schema = s.record(
  {
    selection: s.string({ values: ["tree", "whole", "derived", "push"] }),
    outputs: s.array(s.string(), MAX_COLUMNS),
    settles: s.boolean(),
    pushes: s.boolean(),
    write: WRITE,
  },
  { polls: s.record({ intervalSeconds: s.number() }) },
);

/** Each inlet's name (what its messages start with) and parameters. */
export const INLETS = {
  changed: {
    name: "SourceHost.changed",
    parameters: [{ name: "change", schema: PUSH, bytes: MAX_PUSH_BYTES }],
  },
  featuresPut: {
    name: "FeatureSink.put",
    parameters: [
      { name: "batch", schema: FEATURE_BATCH, bytes: MAX_BATCH_BYTES },
    ],
  },
  pointsPut: {
    name: "PointSink.put",
    parameters: [
      { name: "batch", schema: POINT_BATCH, bytes: MAX_BATCH_BYTES },
    ],
  },
  customPut: {
    name: "CustomSink.put",
    parameters: [
      { name: "batch", schema: CUSTOM_ROWS, bytes: MAX_BATCH_BYTES },
    ],
  },
  modelsPut: {
    name: "ModelSink.put",
    parameters: [
      { name: "batch", schema: MODEL_BATCH, bytes: MAX_BATCH_BYTES },
    ],
  },
  imagesPut: {
    name: "RasterSink.put",
    parameters: [
      { name: "image", schema: RASTER_IMAGE, bytes: MAX_IMAGE_BYTES },
    ],
  },
  remove: {
    name: "RowSink.remove",
    parameters: [{ name: "key", schema: KEY }],
  },
  custom: {
    name: "ContentSinks.custom",
    parameters: [{ name: "feature", schema: s.string({ nonEmpty: true }) }],
  },
  want: {
    name: "BudgetClient.want",
    parameters: [{ name: "want", schema: WANT }],
  },
  settle: {
    name: "BudgetClient.settle",
    parameters: [
      { name: "key", schema: KEY },
      { name: "bytes", schema: s.number(), optional: true },
    ],
  },
  release: {
    name: "BudgetClient.release",
    parameters: [{ name: "key", schema: KEY }],
  },
  submit: {
    name: "SourceJobs.submit",
    parameters: [{ name: "spec", schema: JOB_SPEC, bytes: MAX_JOB_BYTES }],
  },
  capabilities: {
    name: "open",
    parameters: [{ name: "capabilities", schema: CAPABILITIES }],
  },
} as const satisfies Readonly<
  Record<string, { name: string; parameters: readonly Parameter[] }>
>;
