/**
 * The content-source seam's schema table (CS-1188,
 * docs/design/trust-boundary.md): what each `SourceHost` inlet takes, for
 * the trust boundary (`../boundary/`) to copy in. A source is trusted code
 * (CS-1187 A); these schemas give it snapshot semantics, bounded work per
 * call and engine-made text. What a schema can't say (that lengths agree)
 * the inlet's body checks on the copy.
 *
 * Each inlet's outcome is an annotation on its schema (CS-1049's rule 9,
 * CS-1512): its root's and each tagged case's bytes, refusal, after-end and
 * apply rule. docs/design/trust-boundary.md's table is generated from them.
 */
import {
  ABORT_SIGNAL,
  annotate,
  bytesText,
  s,
  type InletSpec,
  type Outcome,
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
/**
 * Most bytes one push copies, every array and string together: a change
 * set's keys and properties at 2 bytes per UTF-16 code unit, an
 * invalidation's keys. One push of 1 048 576 keys of 200 characters (400
 * MiB) is refused at the inlet, though it passes every count (CS-1338 A).
 */
export const MAX_PUSH_BYTES = 256 * 1024 * 1024;
/**
 * Most bytes a source's changes may hold in the queue between apply
 * phases (`SourceRuntime`), as the boundary charged them: past it, its
 * queue collapses into one invalidation of everything. At least
 * `MAX_PUSH_BYTES`, so any push the inlet takes fits an empty queue
 * (checked at load, below).
 */
export const MAX_QUEUED_BYTES = MAX_PUSH_BYTES;
/**
 * Most bytes one push of samples copies: its times, positions, readings
 * and names. At most `MAX_BUFFERED_SAMPLE_BYTES` (checked at load), so a
 * push the inlet takes can wait in an empty buffer.
 */
export const MAX_SAMPLE_PUSH_BYTES = 16 * 1024 * 1024;
/**
 * Most bytes of samples that may wait for their times, every source
 * together, as the boundary charged them: about the 100 000 samples of
 * positions, a few readings and a name each it replaces.
 */
export const MAX_BUFFERED_SAMPLE_BYTES = 16 * 1024 * 1024;
/** Most bytes one job's payload copies, typed arrays, buffers and strings together. */
export const MAX_JOB_BYTES = 256 * 1024 * 1024;
/** Most bytes a call that takes a key copies: a key of 32 768 UTF-16 code units. */
export const MAX_KEY_BYTES = 64 * 1024;
/** Most bytes a want copies: a key of the most `MAX_KEY_BYTES` takes, and its class and origin (8 KiB). */
export const MAX_WANT_BYTES = MAX_KEY_BYTES + 8 * 1024;
/** Most bytes a source's capabilities copy at open: its outputs' and editable properties' names. */
export const MAX_CAPABILITIES_BYTES = 1024 * 1024;

/** A source's queue and sample buffer budgets, and the pushes they hold, in bytes. */
export interface QueueBudgets {
  readonly queued: number;
  readonly push: number;
  readonly buffered: number;
  readonly samplePush: number;
}

/**
 * Throws unless a push the inlet takes always fits an empty queue, and a
 * push of samples an empty sample buffer: the queue's budget is at least
 * the push budget, and the buffer's at least a push of samples' (CS-1049's
 * rule 9). Run on the annotations themselves when this module loads
 * (`QUEUE_BUDGETS`, below `INLETS`).
 */
export function checkQueueBudgets(budgets: QueueBudgets): QueueBudgets {
  if (budgets.queued < budgets.push) {
    throw new Error(
      "source/inlets.ts: a source's queue budget is less than its push budget.",
    );
  }
  if (budgets.buffered < budgets.samplePush) {
    throw new Error(
      "source/inlets.ts: the sample buffer's budget is less than a push of samples' budget.",
    );
  }
  return budgets;
}

/** How deep a change set's property value nests (`checkChangeSet` refuses past 32 levels below it). */
const PLAIN_DEPTH = 33;
/** How deep a job's payload nests. */
const PAYLOAD_DEPTH = 32;

/**
 * One bound for every key a source puts, wants, removes, releases or
 * settles (`MAX_KEY_BYTES` of UTF-16 code units), so it can't put a key it
 * can never remove. A row name takes the same bound (`NAMES`), because a
 * change-set op addresses a row by its name, and an op's key is bounded.
 * An invalidation's keys and a sample's names stay bounded by their
 * pushes' budgets.
 */
const MAX_KEY_UNITS = MAX_KEY_BYTES / 2;
const KEY = s.string({ max: MAX_KEY_UNITS });
const KEY_NONEMPTY = s.string({ nonEmpty: true, max: MAX_KEY_UNITS });
const FINITE = s.number({ finite: true });
const SIZE = s.number({ finite: true, min: 0 });
const float64s = (max: number) => s.typedArray(["Float64Array"], max);
const uint32s = (max: number) => s.typedArray(["Uint32Array"], max);

/**
 * What a row sink's `put` keeps is charged to its source's share of the
 * shared memory budget (CS-1406 A, CS-1784): its copy's bytes, as the
 * engine measures what it holds, until removed. A copy that doesn't fit
 * beside what every source holds is refused at the boundary.
 */
const HELD =
  "what it holds is charged to its source's share of the shared memory budget at its copy's bytes until removed, and a put whose copy doesn't fit beside what every source holds (its key's earlier content included) is refused";

/** A sink's `put`: copied at the call, refused with a throw, and a throw once its content is destroyed. */
const SINK_PUT: Outcome = {
  bytes: MAX_BATCH_BYTES,
  refusal: "throw",
  afterEnd: "throw",
  room: true,
  apply: `replaces what its key held, from the next tick; the source may reuse what it handed over; ${HELD}`,
};

/** A push: what its refusal and a push after its content ends do. */
const PUSHED = { refusal: "invalidate", afterEnd: "drop" } as const;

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
const NAMES = s.array(s.oneOf(KEY, s.undefined()), MAX_ROWS);
const COUNT = s.number({ integer: true, min: 0, max: MAX_ROWS });

/** `FeatureBatch`. */
export const FEATURE_BATCH: Schema = s.record(
  {
    key: KEY_NONEMPTY,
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
    key: KEY_NONEMPTY,
    crs: s.string({ nonEmpty: true }),
    count: COUNT,
    positions: float64s(MAX_VALUES),
  },
  { properties: COLUMNS, credits: CREDITS, names: NAMES },
);

/** `CustomRows`. */
export const CUSTOM_ROWS: Schema = s.record(
  { key: KEY_NONEMPTY, count: COUNT, columns: COLUMNS },
  { credits: CREDITS, names: NAMES },
);

/** `RasterImage`: its footprint's two forms in one record, which form it is checked on the copy. */
export const RASTER_IMAGE: Schema = s.record(
  {
    key: KEY_NONEMPTY,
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
      rgba8: annotate(
        s.record({
          format: s.literal("rgba8"),
          data: s.typedArray(["Uint8Array"], MAX_VALUES),
        }),
        {
          ...SINK_PUT,
          room: undefined, // read at the inlet's root only
          bytes: MAX_IMAGE_BYTES,
          apply:
            "its pixels as given, 4 bytes a pixel, row by row; their length is checked against its size on the copy",
        },
      ),
      encoded: annotate(
        s.record({
          format: s.literal("encoded"),
          mediaType: s.string(),
          data: s.typedArray(["Uint8Array"], MAX_VALUES),
        }),
        {
          ...SINK_PUT,
          room: undefined, // read at the inlet's root only
          bytes: MAX_IMAGE_BYTES,
          apply:
            "its encoded bytes, decoded by the engine before the image shows",
        },
      ),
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
  insert: annotate(
    s.record(
      { op: s.literal("insert"), key: KEY, feature: FEATURE },
      { id: ID },
    ),
    {
      ...PUSHED,
      bytes: MAX_PUSH_BYTES,
      apply:
        "patches the rows of its key in place where they are resident; one for a key nothing resident holds isn't held: its source invalidates the content that holds it, and the reload shows it; a patch its batch can't hold in place (another type or shape, or strings lengthened past the room left in the shared memory budget) invalidates that batch, and the reload brings it",
    },
  ),
  update: annotate(
    s.record(
      { op: s.literal("update"), key: KEY, patch: FEATURE },
      { id: ID, base: s.string(), before: FEATURE, overwrite: OVERWRITE },
    ),
    {
      ...PUSHED,
      bytes: MAX_PUSH_BYTES,
      apply:
        "patches the rows of its key in place where they are resident; for a key nothing resident holds, nothing is held, and the reload brings it; a patch its batch can't hold in place (another type or shape, or strings lengthened past the room left in the shared memory budget) invalidates that batch, and the reload brings it",
    },
  ),
  delete: annotate(
    s.record(
      { op: s.literal("delete"), key: KEY },
      { id: ID, base: s.string(), before: FEATURE, overwrite: OVERWRITE },
    ),
    {
      ...PUSHED,
      bytes: MAX_PUSH_BYTES,
      apply:
        "removes the resident rows of its key; for a key nothing resident holds, nothing is held",
    },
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
    invalidate: annotate(
      s.record(
        { kind: s.literal("invalidate") },
        {
          keys: s.array(s.string(), MAX_INVALIDATION_KEYS),
          region: EXTENT,
          version: s.string({ max: MAX_VERSION_LENGTH }),
        },
      ),
      {
        ...PUSHED,
        bytes: MAX_PUSH_BYTES,
        apply:
          "in the next apply phase: what its keys or region name (everything, when it names neither) is invalidated, and its source selects and loads it again",
      },
    ),
    features: annotate(
      s.record({ kind: s.literal("features"), changes: CHANGE_SET }),
      {
        ...PUSHED,
        bytes: MAX_PUSH_BYTES,
        apply:
          "in the next apply phase, resolved against what is resident: each op applies to resident rows, or isn't held and the reload brings it (CS-1102 A); a change set that fails its check or its resolve becomes an invalidation of everything, reported",
      },
    ),
    samples: annotate(
      s.record({
        kind: s.literal("samples"),
        samples: s.record(
          {
            times: float64s(MAX_SAMPLES),
            names: s.array(s.string(), MAX_SAMPLES),
          },
          {
            positions: float64s(MAX_SAMPLES * 3),
            values: s.dictionary(float64s(MAX_SAMPLES), MAX_COLUMNS),
          },
        ),
      }),
      {
        ...PUSHED,
        bytes: MAX_SAMPLE_PUSH_BYTES,
        apply: `buffered by time, each applied when its time is due; at most ${bytesText(MAX_BUFFERED_SAMPLE_BYTES)} of samples wait, every source together, and a push past that is dropped, reported once per run of drops: the one stated loss, since a reload doesn't bring a sample back and the next one heals a position`,
      },
    ),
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
    key: KEY_NONEMPTY,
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

/**
 * Each inlet (what its messages start with), its parameters and its root's
 * outcome: the call's byte budget, what a refusal does, what a call after
 * its content is destroyed does, and its apply rule.
 */
export const INLETS = {
  changed: {
    name: "SourceHost.changed",
    parameters: [{ name: "change", schema: PUSH }],
    outcome: {
      ...PUSHED,
      bytes: MAX_PUSH_BYTES,
      apply: `queued for the next apply phase, in arrival order, samples aside; past its queue's bounds between apply phases (\`MAX_QUEUED_CHANGES\` ops, or ${bytesText(MAX_QUEUED_BYTES)} as charged here) its whole queue collapses into one invalidation of everything, reported, and its source loads committed state again; a kind it doesn't know is ignored (CS-831's S5)`,
    },
  },
  featuresPut: {
    name: "FeatureSink.put",
    parameters: [{ name: "batch", schema: FEATURE_BATCH }],
    outcome: SINK_PUT,
  },
  pointsPut: {
    name: "PointSink.put",
    parameters: [{ name: "batch", schema: POINT_BATCH }],
    outcome: SINK_PUT,
  },
  customPut: {
    name: "CustomSink.put",
    parameters: [{ name: "batch", schema: CUSTOM_ROWS }],
    outcome: {
      ...SINK_PUT,
      apply: `replaces what its key held in the render feature's rows, which the feature reads at its next render; the source may reuse what it handed over; ${HELD}`,
    },
  },
  modelsPut: {
    name: "ModelSink.put",
    parameters: [{ name: "batch", schema: MODEL_BATCH }],
    outcome: {
      ...SINK_PUT,
      apply:
        "places its decoded asset, kept by reference, under its key from the next tick; an asset is taken by one put only; its upload's measured GPU bytes are charged to its source's share of the shared memory budget until removed, its key's grant ends, and an upload that doesn't fit beside what every source holds is taken back and the put refused",
    },
  },
  imagesPut: {
    name: "RasterSink.put",
    parameters: [{ name: "image", schema: RASTER_IMAGE }],
    outcome: { ...SINK_PUT, bytes: MAX_IMAGE_BYTES },
  },
  remove: {
    name: "RowSink.remove",
    parameters: [{ name: "key", schema: KEY }],
    outcome: {
      bytes: MAX_KEY_BYTES,
      refusal: "throw",
      afterEnd: "drop",
      apply:
        "removes what its key held, from the next tick, and its bytes go back to the shared memory budget; a key it doesn't hold does nothing",
    },
  },
  custom: {
    name: "ContentSinks.custom",
    parameters: [{ name: "feature", schema: s.string({ nonEmpty: true }) }],
    outcome: {
      bytes: MAX_KEY_BYTES,
      refusal: "throw",
      afterEnd: "throw",
      apply:
        "the row sink of the render feature of that ID (\`CustomSink\`): its rows are routed to that feature",
    },
  },
  want: {
    name: "BudgetClient.want",
    parameters: [{ name: "want", schema: WANT }],
    outcome: {
      bytes: MAX_WANT_BYTES,
      refusal: "throw",
      afterEnd: "drop",
      apply:
        "one of this tick's wants, which the budget's arbitration grants or not at the tick's end; a key loading or held already is ignored",
    },
  },
  settle: {
    name: "BudgetClient.settle",
    parameters: [
      { name: "key", schema: KEY },
      { name: "bytes", schema: s.number(), optional: true },
    ],
    outcome: {
      bytes: MAX_KEY_BYTES,
      refusal: "throw",
      afterEnd: "drop",
      apply:
        "its key's slot frees, and the source's own memory for it is held at its bytes from now (0 with no size, CS-1887 A), at most its want's (what the sinks hold is charged as the engine measures it); a size above its want's is reported and counted at its want's bytes, and so is one that isn't a finite number from 0; a key not in flight is reported and ignored",
    },
  },
  release: {
    name: "BudgetClient.release",
    parameters: [{ name: "key", schema: KEY }],
    outcome: {
      bytes: MAX_KEY_BYTES,
      refusal: "throw",
      afterEnd: "drop",
      apply:
        "its key's grant, or what its settle held, goes back to the budget at once; what the sinks hold for it stays charged until removed",
    },
  },
  submit: {
    name: "SourceJobs.submit",
    parameters: [{ name: "spec", schema: JOB_SPEC }],
    outcome: {
      bytes: MAX_JOB_BYTES,
      refusal: "throw",
      afterEnd: "throw",
      apply:
        "the job runs on the worker pool under its content's request scope, and its apply on the main thread; canceled when its content is destroyed",
    },
  },
  capabilities: {
    name: "open",
    parameters: [{ name: "capabilities", schema: CAPABILITIES }],
    outcome: {
      bytes: MAX_CAPABILITIES_BYTES,
      refusal: "throw",
      afterEnd: "never",
      apply:
        "read once, when its source opens: the engine reads this copy from then on, and a refusal fails the open",
    },
  },
} as const satisfies Readonly<Record<string, InletSpec>>;

/**
 * The annotations' own budgets, checked as this module loads: a `const`, so
 * the check is part of evaluating the module, not an effect a bundler keeps
 * it for.
 */
export const QUEUE_BUDGETS: QueueBudgets = checkQueueBudgets({
  queued: MAX_QUEUED_BYTES,
  push: INLETS.changed.outcome.bytes,
  buffered: MAX_BUFFERED_SAMPLE_BYTES,
  samplePush: (PUSH as Extract<Schema, { type: "tagged" }>).cases.samples!
    .outcome!.bytes,
});
