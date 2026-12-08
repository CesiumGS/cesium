// The runtime's job types for a browser's worker pool (CS-1324): a module a
// viewer loads by URL into each of its workers, whose default export runs one
// job type, a pure function of its payload, with its columns transferred in
// and out. No shared memory is required. Cesium 2.0 loads it with
// `WorkerPool.loadDecoder` (its decoders take this shape: one job type per
// module URL).
//
// The job types: `cesium-runtime:scale`, the trivial job; and the source
// framework's four (CS-1795): `source-open`, `source-feed`, `source-tile`
// and `source-decode`, which read a source the host fetches for and return
// its decoded tiles; the 3D Tiles decoder's `tileset-decode` (CS-1437),
// tileset JSON's bytes in and a tile table out (crates/tiles/README.md);
// the time side channel's `time-evaluate` (CS-1804): a channel and a
// scene time in, each object's availability and values out, as columns;
// and the text jobs (CS-1326): `shape-labels` and `glyph-table`. The
// runtime never fetches a source's bytes: a step lists what it needs, and
// the host fetches it and feeds it back.
//
// The module imports nothing, so a bundler can ship it as a file of its own,
// unchanged. Three things come from the host, never from a job's payload:
//
// - The WebAssembly module's URL is pinned when the job types load: the
//   viewer puts it in this module's own URL, as `?cesium-runtime-wasm=<url>`
//   (`jobTypesUrl`), and a payload that names another module is ignored. A
//   different URL is a different module instance, with its own state.
// - The job type this instance runs, as `&cesium-runtime-job=<type>` in the
//   same URL (`jobTypesUrl`'s third argument; the scale job without it).
// - Every request goes through the job's context (`context.fetch`), which a
//   viewer's decoder host makes through the page's provider: its origin
//   rules, hooks and credentials apply. The module never calls the global
//   `fetch` (test/fetchSeam.test.ts scans this file for it), and a host
//   without one refuses the job.
//
// The WebAssembly module is compiled once for the host's whole pool when
// the job's context offers it (`context.wasmModule`, CS-2004): the first job
// to need it fetches and compiles it, and every job type on every worker
// gets that compiled module, so its code is compiled and held once. Without
// it, each instance of this file (one per job type per worker) fetches and
// compiles its own. Each instance makes its own instance of the module, and
// makes it again only after a job leaves its memory past
// `KEEP_MEMORY_BYTES`: a module's memory never shrinks, so a large decode
// would otherwise hold the worker at its peak for the worker's life.
//
// The text jobs (CS-1326) move their columns as one packet each way
// (crates/styling/src/packet.rs): the columns are written into the module's
// memory, the job runs, and the result's columns come back as typed arrays
// over one buffer, which is transferred.

/** The package's version: the module's must be this one. */
export const VERSION = "0.1.0";

/** The trivial job: a single-precision column multiplied by a factor. */
export const SCALE_JOB = "cesium-runtime:scale";
/** Opens a source: its kind and options in, its first step out. */
export const SOURCE_OPEN_JOB = "cesium-runtime:source-open";
/** Feeds a need's bytes to a source: its state and the bytes in, the next step out. */
export const SOURCE_FEED_JOB = "cesium-runtime:source-feed";
/**
 * A tile's needs: the source's index and the tile's key in, its needs out;
 * with a `state` when the index has to grow first (feed the needs with it,
 * as after open, then ask again with the new index). No needs: the source
 * has no such tile, and decoding it with no parts gives an empty tile.
 */
export const SOURCE_TILE_JOB = "cesium-runtime:source-tile";
/** Decodes a tile: the index, the key and its needs' bytes in, a decoded tile out. */
export const SOURCE_DECODE_JOB = "cesium-runtime:source-decode";
/** Flattens tileset JSON: its bytes in, a tile table out (crates/tiles/README.md). */
export const TILESET_DECODE_JOB = "cesium-runtime:tileset-decode";
/** Evaluates a time side channel: the channel and a time (TT) in, columns out. */
export const TIME_EVALUATE_JOB = "cesium-runtime:time-evaluate";

/**
 * Text shaping, label candidates and line windows (CS-1326). Provisional, as
 * are the glyph table's name and the packets both move in: CS-1328 (the
 * collision stage's specification and data layouts) and the stage catalog,
 * build item 1 in docs/design/styling-pipeline.md (section 12), reshape them
 * as the styling pipeline's stages.
 */
export const SHAPE_LABELS_JOB = "cesium-runtime:shape-labels";

/** A font's outlines as a glyph table (CS-1326). Provisional (see above). */
export const GLYPH_TABLE_JOB = "cesium-runtime:glyph-table";

/** Every job type these job types run (the keys of `JOBS`, below). */
const JOB_TYPES = new Set([
  SCALE_JOB,
  SOURCE_OPEN_JOB,
  SOURCE_FEED_JOB,
  SOURCE_TILE_JOB,
  SOURCE_DECODE_JOB,
  TILESET_DECODE_JOB,
  TIME_EVALUATE_JOB,
  SHAPE_LABELS_JOB,
  GLYPH_TABLE_JOB,
]);

/** The query parameter that carries the WebAssembly module's URL. */
const WASM_PARAM = "cesium-runtime-wasm";
/** The query parameter that names the job type an instance runs. */
const JOB_PARAM = "cesium-runtime-job";

/**
 * This module's URL, with the WebAssembly module's pinned in it, and the job
 * type it runs: what a viewer passes to its pool's `loadDecoder`, once per
 * job type. `jobsUrl` may already have a query, and keeps it.
 * @param {string | URL} jobsUrl where this module is served
 * @param {string | URL} wasmUrl where the WebAssembly module is served
 * @param {string} [job] the job type; the scale job when left out
 * @returns {string}
 */
export function jobTypesUrl(jobsUrl, wasmUrl, job = SCALE_JOB) {
  if (!JOB_TYPES.has(job)) {
    throw new TypeError(`cesium-runtime: no job type "${job}"`);
  }
  const url = new URL(String(jobsUrl));
  url.searchParams.set(WASM_PARAM, String(wasmUrl));
  // The trivial job is what a URL names by default, so its URL stays as it was.
  if (job !== SCALE_JOB) {
    url.searchParams.set(JOB_PARAM, job);
  }
  return url.href;
}

const OWN_URL = new URL(import.meta.url).searchParams;
/** The URL this instance of the module was loaded with, or undefined. */
const PINNED = OWN_URL.get(WASM_PARAM) ?? "";
/** The job type this instance runs. */
const JOB = OWN_URL.get(JOB_PARAM) ?? SCALE_JOB;

/** A job's status from the module (crates/wasm/src/lib.rs, source.rs). */
const STATUS_OK = 0;
/** The module's status for a refusal: its result is the reason, as text. */
const STATUS_REFUSED = 2;

/** `major << 16 | minor << 8 | patch`, as the module reports its version. */
function packed(version) {
  const [major, minor, patch] = version.split(".").map(Number);
  return (major << 16) | (minor << 8) | patch;
}

function unpacked(value) {
  return `${value >>> 16}.${(value >>> 8) & 0xff}.${value & 0xff}`;
}

/**
 * A worker keeps its instance after a job while the module's memory is at
 * most this: 64 MiB, room for every job type's ordinary jobs. A job that
 * leaves it larger (a tileset of tens of megabytes of JSON takes hundreds)
 * drops the instance, and the next job makes a fresh one from the compiled
 * module: a few milliseconds, against holding the peak for the worker's
 * life.
 */
export const KEEP_MEMORY_BYTES = 64 * 1024 * 1024;

/** The compiled module, compiling or compiled; undefined after a failure. */
let compiling;
/** The instance's exports, instantiating or ready; undefined when dropped. */
let loading;
/** The exports `loading` resolved to, once it has. */
let loaded;
/**
 * Set once the host's shared module (`context.wasmModule`) turned out to be
 * another version: from then on this instance fetches and compiles its own,
 * so a redeployed module loads without a reload of the page.
 */
let compileOwn = false;

/**
 * The module instances that trapped. A trap leaves an instance's memory in an
 * unknown state, so nothing more runs in it: `run` checks this right before
 * each job's call, and loads a fresh instance for a job that awaited the
 * same load as the job that trapped.
 * @type {WeakSet<WebAssembly.Exports>}
 */
const trapped = new WeakSet();

/** Marks `exports` as trapped and drops it, so the next job makes a fresh instance. */
function dropTrapped(exports) {
  trapped.add(exports);
  if (exports === loaded) {
    loading = undefined;
    loaded = undefined;
  }
}

/** Drops the instance when `error` is a trap (a `WebAssembly.RuntimeError`). */
function noteTrap(exports, error) {
  if (error instanceof WebAssembly.RuntimeError) {
    dropTrapped(exports);
  }
}

/**
 * `attempt`, which `reset` forgets when it fails while it is still the
 * `current` one, so the next job tries again.
 * @template T
 * @param {Promise<T>} attempt
 * @param {() => Promise<T> | undefined} current
 * @param {() => void} reset
 */
function retryAfter(attempt, current, reset) {
  attempt.catch(() => {
    if (current() === attempt) {
      reset();
    }
  });
  return attempt;
}

/**
 * The pinned module, fetched and compiled once: once for the host's pool
 * when `share` is given (the job context's `wasmModule`), else once here.
 * @param {(url: string) => Promise<Response>} get the job context's fetch
 * @param {((url: string, compile: () => Promise<WebAssembly.Module>) => Promise<WebAssembly.Module>) | undefined} share
 */
function compiled(get, share) {
  if (compiling === undefined) {
    const compile = async () => {
      const response = await get(PINNED);
      if (!response.ok) {
        throw new Error(
          `cesium-runtime: its WebAssembly module didn't load (HTTP ${response.status})`,
        );
      }
      return WebAssembly.compile(await response.arrayBuffer());
    };
    compiling = retryAfter(
      typeof share === "function" && !compileOwn
        ? share(PINNED, compile)
        : compile(),
      () => compiling,
      () => {
        compiling = undefined;
      },
    );
  }
  return compiling;
}

/**
 * The pinned module's instance. A failed load fails each job that waits on
 * it, and the next job loads it again. A module of another version is
 * fetched again too: when it was the host's shared module, this instance
 * compiles its own from then on (`compileOwn`), since the host keeps the
 * module it shared. No message carries the URL.
 * @param {(url: string) => Promise<Response>} get the job context's fetch
 */
function runtime(get, share) {
  if (loading === undefined) {
    if (PINNED === "") {
      return Promise.reject(
        new Error(
          "cesium-runtime: these job types were loaded without their WebAssembly module's URL (jobTypesUrl)",
        ),
      );
    }
    loading = retryAfter(
      (async () => {
        const instance = await WebAssembly.instantiate(
          await compiled(get, share),
          {},
        );
        const exports = instance.exports;
        const version = exports.cesium_runtime_version();
        if (version !== packed(VERSION)) {
          compiling = undefined;
          compileOwn = true;
          throw new Error(
            `cesium-runtime: its WebAssembly module is version ${unpacked(version)}; these job types are ${VERSION}`,
          );
        }
        loaded = exports;
        return exports;
      })(),
      () => loading,
      () => {
        loading = undefined;
      },
    );
  }
  return loading;
}

/**
 * After a job on `exports`: drops the instance when its memory has grown
 * past `KEEP_MEMORY_BYTES`, so the worker gives that memory back once the
 * job's results are out of it.
 */
function release(exports) {
  if (
    exports === loaded &&
    exports.memory.buffer.byteLength > KEEP_MEMORY_BYTES
  ) {
    loading = undefined;
    loaded = undefined;
  }
}

function checkScale(payload) {
  if (!(payload.values instanceof Float32Array)) {
    throw new TypeError("cesium-runtime:scale: `values` is a Float32Array");
  }
  if (typeof payload.factor !== "number") {
    throw new TypeError("cesium-runtime:scale: `factor` is a number");
  }
}

/**
 * `cesium-runtime:scale`: `values` (a Float32Array, transferred) times
 * `factor`, computed in the WebAssembly module. The answer comes back in the
 * same buffer, transferred again.
 */
function scale(exports, payload) {
  const { values, factor } = payload;
  const bytes = values.byteLength;
  if (bytes > 0) {
    // An unsigned address: the module's pointers are u32, and a block above
    // 2 GiB would read as negative. The module's memory never shrinks: a
    // column that grows it past KEEP_MEMORY_BYTES drops the instance after
    // the job (`release`).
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
    } catch (error) {
      noteTrap(exports, error);
      throw error;
    } finally {
      // Nothing more runs in an instance that trapped (`trapped`).
      if (!trapped.has(exports)) {
        exports.cesium_runtime_free(ptr, bytes);
      }
    }
  }
  return {
    result: { values, version: VERSION },
    transfer: [values.buffer],
  };
}

// ---- Packets (crates/styling/src/packet.rs) ------------------------------

const MAGIC = 0x31505243; // "CRP1", little-endian
const KIND_U8 = 1;
const KIND_U32 = 2;
const KIND_F32 = 3;
const KIND_F64 = 4;
const KIND_OF = new Map([
  [Uint8Array, KIND_U8],
  [Uint32Array, KIND_U32],
  [Float32Array, KIND_F32],
  [Float64Array, KIND_F64],
]);
/** The most columns a packet has. */
const MAX_COLUMNS = 64;
/** The most columns a packet has. */

/**
 * One packet from columns, each a typed array of a kind the packet holds.
 * @param {ArrayBufferView[]} columns
 * @returns {Uint8Array}
 */
function writePacket(columns) {
  const table = 8 + 16 * columns.length;
  let offset = Math.ceil(table / 8) * 8;
  const offsets = columns.map((column) => {
    const at = offset;
    offset = Math.ceil((offset + column.byteLength) / 8) * 8;
    return at;
  });
  const bytes = new Uint8Array(offset);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, columns.length, true);
  columns.forEach((column, i) => {
    const kind = KIND_OF.get(column.constructor);
    const at = 8 + 16 * i;
    view.setUint32(at, kind, true);
    view.setUint32(at + 4, column.length, true);
    view.setUint32(at + 8, offsets[i], true);
    bytes.set(
      new Uint8Array(column.buffer, column.byteOffset, column.byteLength),
      offsets[i],
    );
  });
  return bytes;
}

/**
 * The columns of a result packet, as typed arrays over `buffer`, which holds
 * nothing else.
 * @param {ArrayBuffer} buffer
 * @returns {(Uint8Array | Uint32Array | Float32Array | Float64Array)[]}
 */
function readPacket(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8 || view.getUint32(0, true) !== MAGIC) {
    throw new Error("cesium-runtime: the module's result isn't a packet");
  }
  const count = view.getUint32(4, true);
  if (count > MAX_COLUMNS || 8 + 16 * count > buffer.byteLength) {
    throw new Error("cesium-runtime: the module's result has a bad table");
  }
  const types = [null, Uint8Array, Uint32Array, Float32Array, Float64Array];
  const columns = [];
  for (let i = 0; i < count; i++) {
    const at = 8 + 16 * i;
    const Type = types[view.getUint32(at, true)];
    const length = view.getUint32(at + 4, true);
    const offset = view.getUint32(at + 8, true);
    if (
      Type === undefined ||
      Type === null ||
      offset % 8 !== 0 ||
      offset + length * Type.BYTES_PER_ELEMENT > buffer.byteLength
    ) {
      throw new Error("cesium-runtime: the module's result has a bad column");
    }
    columns.push(new Type(buffer, offset, length));
  }
  return columns;
}

// The source framework's jobs (CS-1795). Each copies its inputs into the
// module, makes one call, copies the result's payload out into a fresh
// ArrayBuffer (the one copy a result pays, since the module's memory isn't
// shared), releases the result and frees the inputs, so no worker keeps
// anything between jobs. A refusal comes back as the runtime's fixed text,
// which never holds the source's content.

/** The largest number a step's u64 field may hold here: 2^53 − 1. */
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A payload field as bytes: a Uint8Array, an ArrayBuffer, or a view of one. */
function bytesOf(value, job, field) {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError(`${job}: \`${field}\` is bytes`);
}

function checkKind(payload, job) {
  if (typeof payload.kind !== "string") {
    throw new TypeError(`${job}: \`kind\` is a string`);
  }
}

function checkKey(payload, job) {
  const key = payload.key;
  if (
    typeof key !== "object" ||
    key === null ||
    ![key.level, key.x, key.y].every(
      (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff,
    )
  ) {
    throw new TypeError(`${job}: \`key\` is { level, x, y }, whole numbers`);
  }
}

/**
 * Copies `inputs` into the module, calls `call` with each one's address and
 * length, and frees them.
 */
function withInputs(exports, inputs, job, call) {
  const blocks = [];
  try {
    for (const input of inputs) {
      const ptr =
        input.byteLength === 0
          ? 0
          : exports.cesium_runtime_alloc(input.byteLength) >>> 0;
      if (input.byteLength > 0 && ptr === 0) {
        throw new RangeError(`${job}: no memory for its input`);
      }
      blocks.push([ptr, input.byteLength]);
    }
    // Views after every allocation: each may have grown the memory.
    for (let i = 0; i < inputs.length; i++) {
      const [ptr, length] = blocks[i];
      if (length > 0) {
        new Uint8Array(exports.memory.buffer, ptr, length).set(inputs[i]);
      }
    }
    return call(blocks);
  } catch (error) {
    noteTrap(exports, error);
    throw error;
  } finally {
    // Nothing more runs in an instance that trapped (`trapped`): a free
    // could trap again and hide the first error.
    if (!trapped.has(exports)) {
      for (const [ptr, length] of blocks) {
        if (length > 0) {
          exports.cesium_runtime_free(ptr, length);
        }
      }
    }
  }
}

/** A result's payload, copied out; the result is released either way. */
function take(exports, result, job) {
  try {
    const status = exports.cesium_runtime_result_status(result);
    const ptr = exports.cesium_runtime_result_data(result) >>> 0;
    const length = exports.cesium_runtime_result_bytes(result) >>> 0;
    if (status !== STATUS_OK) {
      throw new Error(
        `${job}: ${decoder.decode(new Uint8Array(exports.memory.buffer, ptr, length))}`,
      );
    }
    return exports.memory.buffer.slice(ptr, ptr + length);
  } catch (error) {
    noteTrap(exports, error);
    throw error;
  } finally {
    if (!trapped.has(exports)) {
      exports.cesium_runtime_result_release(result);
    }
  }
}

/** The step versions these job types read: 0.1 and 0.2. */
const STEP_MAJOR = 0;
const STEP_MINORS = [1, 2];

/**
 * A step payload's needs and data (crates/source/src/step.rs), when its
 * kind (the word at 16) is one of `kinds`: 0 needs with a state, 1 ready
 * with the index, 2 a tile's needs. Any other version or kind is refused.
 */
function readStep(buffer, job, kinds) {
  const view = new DataView(buffer);
  const u32 = (at) => view.getUint32(at, true);
  if (
    buffer.byteLength < 32 ||
    u32(0) !== 0x53535243 ||
    view.getUint16(4, true) !== STEP_MAJOR ||
    !STEP_MINORS.includes(view.getUint16(6, true))
  ) {
    throw new Error(
      `${job}: the runtime's step isn't one these job types read`,
    );
  }
  const header = u32(8);
  const count = u32(20);
  const stride = u32(24);
  const dataBytes = u32(28);
  const end = header + count * stride + dataBytes;
  if (
    header < 32 ||
    stride < 40 ||
    end !== u32(12) ||
    end > buffer.byteLength
  ) {
    throw new Error(`${job}: the runtime's step doesn't hold`);
  }
  if (!kinds.includes(u32(16))) {
    throw new Error(`${job}: a step of a kind these job types don't read here`);
  }
  const big = (at) => {
    const value = view.getBigUint64(at, true);
    if (value > MAX_SAFE) {
      throw new RangeError(`${job}: a need past 2^53 bytes`);
    }
    return Number(value);
  };
  const needs = [];
  for (let i = 0; i < count; i++) {
    const at = header + i * stride;
    const resource = u32(at + 4);
    switch (u32(at)) {
      case 1:
        needs.push({ kind: "whole", resource });
        break;
      case 2:
        needs.push({
          kind: "range",
          resource,
          start: big(at + 8),
          length: big(at + 16),
        });
        break;
      case 3:
        needs.push({
          kind: "tile",
          resource,
          key: { level: u32(at + 24), x: u32(at + 28), y: u32(at + 32) },
        });
        break;
      default:
        throw new Error(`${job}: a need of a kind these job types don't know`);
    }
  }
  const dataAt = header + count * stride;
  return {
    what: u32(16),
    needs,
    data: buffer.slice(dataAt, dataAt + dataBytes),
  };
}

/** A step from `open` or `feed`: its needs and state, or the source's index. */
function stepResult(buffer, job) {
  const step = readStep(buffer, job, [0, 1]);
  const result =
    step.what === 1
      ? { ready: true, needs: [], index: step.data }
      : { ready: false, needs: step.needs, state: step.data };
  return {
    result: { ...result, version: VERSION },
    transfer: [step.data],
  };
}

// The time side channel's job (CS-1804). The evaluated columns
// (crates/time-channel/README.md, `CRTV`) are copied out once, like a
// decoded tile, and read here as typed arrays over that copy.

/** The evaluated columns' magic, `CRTV`. */
const VALUES_MAGIC = 0x56545243;

/** The evaluated columns' kinds by number (the crate's `Kind`). */
const TIME_KINDS = new Map([
  [1, "plain"],
  [2, "unit-quaternion"],
]);

/**
 * The evaluated columns as typed arrays over `buffer`, each checked to lie
 * inside it.
 * @param {ArrayBuffer} buffer the columns, copied out of the module
 * @param {string} job the job type, for messages
 */
function readTimeValues(buffer, job) {
  const view = new DataView(buffer);
  const u32 = (at) => view.getUint32(at, true);
  const bad = () =>
    new Error(`${job}: the runtime's evaluated columns don't hold`);
  if (
    buffer.byteLength < 56 ||
    u32(0) !== VALUES_MAGIC ||
    view.getUint16(4, true) !== 0 ||
    u32(12) !== buffer.byteLength
  ) {
    throw bad();
  }
  const objects = u32(24);
  const count = u32(28);
  const fits = (at, length) => at + length <= buffer.byteLength;
  const availabilityAt = u32(32);
  const recordsAt = u32(36);
  const stride = u32(40);
  const stringsAt = u32(44);
  const stringsLength = u32(48);
  if (
    stride < 24 ||
    !fits(availabilityAt, objects) ||
    !fits(recordsAt, count * stride) ||
    !fits(stringsAt, stringsLength)
  ) {
    throw bad();
  }
  const properties = [];
  for (let p = 0; p < count; p++) {
    const r = recordsAt + p * stride;
    const nameAt = u32(r);
    const nameLength = u32(r + 4);
    const components = u32(r + 12);
    const valuesAt = u32(r + 16);
    const statusAt = u32(r + 20);
    // A kind a newer minor version adds is refused, not read as another:
    // the values' meaning depends on it (the crate's README.md, "Status").
    const kind = TIME_KINDS.get(u32(r + 8));
    if (kind === undefined) {
      throw new Error(
        `${job}: a property of a kind this reader doesn't know in the runtime's evaluated columns`,
      );
    }
    if (
      nameAt + nameLength > stringsLength ||
      valuesAt % 8 !== 0 ||
      !fits(valuesAt, objects * components * 8) ||
      !fits(statusAt, objects)
    ) {
      throw bad();
    }
    properties.push({
      name: decoder.decode(
        new Uint8Array(buffer, stringsAt + nameAt, nameLength),
      ),
      kind,
      components,
      values: new Float64Array(buffer, valuesAt, objects * components),
      status: new Uint8Array(buffer, statusAt, objects),
    });
  }
  return {
    tt: view.getFloat64(16, true),
    objects,
    available: new Uint8Array(buffer, availabilityAt, objects),
    properties,
  };
}

/**
 * Runs a packet job in the module: writes `columns` in, calls
 * `cesium_runtime_job`, and returns the result's columns over one new buffer.
 * A refusal throws with the module's reason. A trap (the module's panic)
 * marks the instance as trapped and drops it, so the next job starts a fresh
 * one.
 * @param {WebAssembly.Exports} exports
 * @param {string} label the job type, for messages
 * @param {number} job the module's job number
 * @param {ArrayBufferView[]} columns
 */
function packetJob(exports, label, job, columns) {
  const input = writePacket(columns);
  // Unsigned addresses (see `scale`); each block is freed when done.
  const inPtr = exports.cesium_runtime_alloc(input.length) >>> 0;
  if (inPtr === 0) {
    throw new RangeError(`${label}: no memory for ${input.length} bytes`);
  }
  // Room for the result's address and length: two 32-bit words.
  const outRoom = exports.cesium_runtime_alloc(8) >>> 0;
  if (outRoom === 0) {
    exports.cesium_runtime_free(inPtr, input.length);
    throw new RangeError(`${label}: no memory`);
  }
  let resultPtr = 0;
  let resultLength = 0;
  try {
    new Uint8Array(exports.memory.buffer, inPtr, input.length).set(input);
    let status;
    try {
      status = exports.cesium_runtime_job(
        job,
        inPtr,
        input.length,
        outRoom,
        outRoom + 4,
      );
    } catch (error) {
      // A trap leaves the module's memory in an unknown state.
      dropTrapped(exports);
      throw new Error(
        `${label}: the module trapped (${error?.message ?? error})`,
        { cause: error },
      );
    }
    const words = new Uint32Array(exports.memory.buffer, outRoom, 2);
    resultPtr = words[0];
    resultLength = words[1];
    if (status === STATUS_REFUSED) {
      const reason = decoder.decode(
        new Uint8Array(exports.memory.buffer, resultPtr, resultLength),
      );
      throw new Error(`${label}: refused: ${reason}`);
    }
    if (status !== STATUS_OK) {
      throw new Error(`${label}: the job failed (${status})`);
    }
    // Copied out, so the module's memory holds nothing of the result.
    const buffer = exports.memory.buffer.slice(
      resultPtr,
      resultPtr + resultLength,
    );
    return { columns: readPacket(buffer), buffer };
  } finally {
    // After a trap nothing more runs in the instance: not even the frees,
    // which could trap again and hide the first error.
    if (!trapped.has(exports)) {
      if (resultPtr !== 0) {
        exports.cesium_runtime_free(resultPtr, resultLength);
      }
      exports.cesium_runtime_free(outRoom, 8);
      exports.cesium_runtime_free(inPtr, input.length);
    }
  }
}

/** A typed-array field of a payload, or a thrown error naming it. */
function field(label, payload, name, Type) {
  const value = payload[name];
  if (!(value instanceof Type)) {
    throw new TypeError(`${label}: \`${name}\` is a ${Type.name}`);
  }
  return value;
}

/** A number field of a payload. */
function numberField(label, payload, name) {
  const value = payload[name];
  if (typeof value !== "number") {
    throw new TypeError(`${label}: \`${name}\` is a number`);
  }
  return value;
}

/** The glyph table's input columns: the font's bytes. */
function glyphTableColumns(payload) {
  return [field(GLYPH_TABLE_JOB, payload, "font", Uint8Array)];
}

/**
 * `cesium-runtime:glyph-table`: a font's outlines as a table (see
 * `GlyphTableResult`). `font` is the font file's bytes; it is copied, not
 * transferred, so one font serves many jobs.
 */
function glyphTable(exports, payload) {
  const { columns, buffer } = packetJob(
    exports,
    GLYPH_TABLE_JOB,
    1,
    glyphTableColumns(payload),
  );
  const [curveOffsets, curves, advances, bounds] = columns;
  return {
    result: { curveOffsets, curves, advances, bounds, version: VERSION },
    transfer: [buffer],
  };
}

/** The label job's input columns, in the packet's order. */
function shapeLabelsColumns(payload) {
  const label = SHAPE_LABELS_JOB;
  return [
    field(label, payload, "font", Uint8Array),
    field(label, payload, "text", Uint8Array),
    field(label, payload, "textOffsets", Uint32Array),
    field(label, payload, "anchors", Float64Array),
    field(label, payload, "featureKeys", Uint32Array),
    field(label, payload, "sizes", Float32Array),
    field(label, payload, "maxSizes", Float32Array),
    field(label, payload, "placements", Uint32Array),
    field(label, payload, "lineOffsets", Uint32Array),
    field(label, payload, "line", Float64Array),
    field(label, payload, "anchorDistances", Float64Array),
    Float64Array.of(
      numberField(label, payload, "unitsPerPixel"),
      numberField(label, payload, "padding"),
    ),
  ];
}

/**
 * `cesium-runtime:shape-labels`: shapes each label's text with the font and
 * writes its candidates and, for a label along a line, its window (see
 * `ShapeLabelsPayload` and `ShapeLabelsResult`). Every column but `font` is
 * transferred in.
 */
function shapeLabels(exports, payload) {
  const { columns: out, buffer } = packetJob(
    exports,
    SHAPE_LABELS_JOB,
    2,
    shapeLabelsColumns(payload),
  );
  const [
    glyphOffsets,
    glyphId,
    glyphOffset,
    glyphAdvance,
    extent,
    candidateCount,
    candidates,
    flags,
    windowCount,
    window,
    windowAnchorDistance,
    windowError,
    anchors,
    featureKeys,
    sizes,
    anchorDistances,
  ] = out;
  return {
    result: {
      glyphOffsets,
      glyphId,
      glyphOffset,
      glyphAdvance,
      extent,
      candidateCount,
      candidates,
      flags,
      windowCount,
      window,
      windowAnchorDistance,
      windowError,
      anchors,
      featureKeys,
      sizes,
      anchorDistances,
      version: VERSION,
    },
    transfer: [buffer],
  };
}

const JOBS = {
  [SCALE_JOB]: { check: checkScale, run: scale },
  [SOURCE_OPEN_JOB]: {
    check(payload) {
      checkKind(payload, SOURCE_OPEN_JOB);
      if (payload.options !== undefined) {
        bytesOf(payload.options, SOURCE_OPEN_JOB, "options");
      }
    },
    run(exports, payload) {
      const options =
        payload.options === undefined
          ? new Uint8Array(0)
          : bytesOf(payload.options, SOURCE_OPEN_JOB, "options");
      const buffer = withInputs(
        exports,
        [encoder.encode(payload.kind), options],
        SOURCE_OPEN_JOB,
        ([kind, opts]) =>
          take(
            exports,
            exports.cesium_runtime_source_open(...kind, ...opts),
            SOURCE_OPEN_JOB,
          ),
      );
      return stepResult(buffer, SOURCE_OPEN_JOB);
    },
  },
  [SOURCE_FEED_JOB]: {
    check(payload) {
      checkKind(payload, SOURCE_FEED_JOB);
      bytesOf(payload.state, SOURCE_FEED_JOB, "state");
      bytesOf(payload.bytes, SOURCE_FEED_JOB, "bytes");
      if (
        !Number.isInteger(payload.need) ||
        payload.need < 0 ||
        payload.need > 0xffffffff
      ) {
        throw new TypeError(`${SOURCE_FEED_JOB}: \`need\` is a whole number`);
      }
    },
    run(exports, payload) {
      const buffer = withInputs(
        exports,
        [
          encoder.encode(payload.kind),
          bytesOf(payload.state, SOURCE_FEED_JOB, "state"),
          bytesOf(payload.bytes, SOURCE_FEED_JOB, "bytes"),
        ],
        SOURCE_FEED_JOB,
        ([kind, state, bytes]) =>
          take(
            exports,
            exports.cesium_runtime_source_feed(
              ...kind,
              ...state,
              payload.need,
              ...bytes,
            ),
            SOURCE_FEED_JOB,
          ),
      );
      return stepResult(buffer, SOURCE_FEED_JOB);
    },
  },
  [SOURCE_TILE_JOB]: {
    check(payload) {
      checkKind(payload, SOURCE_TILE_JOB);
      bytesOf(payload.index, SOURCE_TILE_JOB, "index");
      checkKey(payload, SOURCE_TILE_JOB);
    },
    run(exports, payload) {
      const { level, x, y } = payload.key;
      const buffer = withInputs(
        exports,
        [
          encoder.encode(payload.kind),
          bytesOf(payload.index, SOURCE_TILE_JOB, "index"),
        ],
        SOURCE_TILE_JOB,
        ([kind, index]) =>
          take(
            exports,
            exports.cesium_runtime_source_tile(...kind, ...index, level, x, y),
            SOURCE_TILE_JOB,
          ),
      );
      const step = readStep(buffer, SOURCE_TILE_JOB, [0, 2]);
      // What 0 (step 0.2): the index has to grow first (a PMTiles leaf
      // directory). Fetch these needs, feed them with `state` as after
      // open until the feed is ready, then ask for the tile again with the
      // new index.
      return step.what === 0
        ? {
            result: { needs: step.needs, state: step.data, version: VERSION },
            transfer: [step.data],
          }
        : { result: { needs: step.needs, version: VERSION }, transfer: [] };
    },
  },
  [SOURCE_DECODE_JOB]: {
    check(payload) {
      checkKind(payload, SOURCE_DECODE_JOB);
      bytesOf(payload.index, SOURCE_DECODE_JOB, "index");
      checkKey(payload, SOURCE_DECODE_JOB);
      if (!Array.isArray(payload.parts)) {
        throw new TypeError(
          `${SOURCE_DECODE_JOB}: \`parts\` is an array of bytes`,
        );
      }
      for (const part of payload.parts) {
        bytesOf(part, SOURCE_DECODE_JOB, "parts");
      }
    },
    run(exports, payload) {
      const { level, x, y } = payload.key;
      const parts = payload.parts.map((p) =>
        bytesOf(p, SOURCE_DECODE_JOB, "parts"),
      );
      // The parts' addresses and lengths, as the module's words (u32).
      const table = new Uint8Array(8 * parts.length);
      const tile = withInputs(
        exports,
        [
          encoder.encode(payload.kind),
          bytesOf(payload.index, SOURCE_DECODE_JOB, "index"),
          table,
          ...parts,
        ],
        SOURCE_DECODE_JOB,
        ([kind, index, words, ...blocks]) => {
          if (blocks.length > 0) {
            const pairs = new Uint32Array(
              exports.memory.buffer,
              words[0],
              2 * blocks.length,
            );
            blocks.forEach(([ptr, length], i) => {
              pairs[2 * i] = ptr;
              pairs[2 * i + 1] = length;
            });
          }
          return take(
            exports,
            exports.cesium_runtime_source_decode(
              ...kind,
              ...index,
              level,
              x,
              y,
              words[0],
              blocks.length,
            ),
            SOURCE_DECODE_JOB,
          );
        },
      );
      // The decoded tile, copied out of the module's memory once, and
      // transferred: read it with cesium_runtime_tile.js's readDecodedTile.
      return { result: { tile, version: VERSION }, transfer: [tile] };
    },
  },
  [TILESET_DECODE_JOB]: {
    check(payload) {
      bytesOf(payload.json, TILESET_DECODE_JOB, "json");
    },
    run(exports, payload) {
      const table = withInputs(
        exports,
        [bytesOf(payload.json, TILESET_DECODE_JOB, "json")],
        TILESET_DECODE_JOB,
        ([json]) =>
          take(
            exports,
            exports.cesium_runtime_tileset_decode(...json),
            TILESET_DECODE_JOB,
          ),
      );
      // The tile table, copied out of the module's memory once, and
      // transferred: typed arrays read its columns in place.
      return { result: { table, version: VERSION }, transfer: [table] };
    },
  },
  [TIME_EVALUATE_JOB]: {
    check(payload) {
      bytesOf(payload.channel, TIME_EVALUATE_JOB, "channel");
      if (typeof payload.tt !== "number") {
        throw new TypeError(
          `${TIME_EVALUATE_JOB}: \`tt\` is a number (TT seconds past J2000)`,
        );
      }
    },
    run(exports, payload) {
      const buffer = withInputs(
        exports,
        [bytesOf(payload.channel, TIME_EVALUATE_JOB, "channel")],
        TIME_EVALUATE_JOB,
        ([channel]) =>
          take(
            exports,
            exports.cesium_runtime_time_evaluate(...channel, payload.tt),
            TIME_EVALUATE_JOB,
          ),
      );
      // The columns, copied out of the module's memory once, and
      // transferred with their views.
      return {
        result: {
          ...readTimeValues(buffer, TIME_EVALUATE_JOB),
          version: VERSION,
        },
        transfer: [buffer],
      };
    },
  },
  [SHAPE_LABELS_JOB]: {
    check: shapeLabelsColumns,
    run: shapeLabels,
  },
  [GLYPH_TABLE_JOB]: {
    check: glyphTableColumns,
    run: glyphTable,
  },
};

/** How many times a job loads a fresh instance after finding its own trapped. */
const RELOADS = 2;

/**
 * Runs one job of the type this instance was loaded for (`jobTypesUrl`).
 * @param {Record<string, unknown>} payload
 * @param {{ signal?: AbortSignal, fetch?: (url: string) => Promise<Response> }} [context]
 */
export default async function run(payload, context) {
  const job = Object.hasOwn(JOBS, JOB) ? JOBS[JOB] : undefined;
  if (job === undefined) {
    throw new Error(
      "cesium-runtime: these job types were loaded for a job type they don't have",
    );
  }
  job.check(payload);
  const get = context?.fetch;
  if (typeof get !== "function") {
    throw new Error(
      `${JOB}: the host gave its job no \`fetch\`, and these job types make no request of their own`,
    );
  }
  const share = context.wasmModule;
  let exports = await runtime(get, share);
  // A job that awaited the same load as one that trapped holds the trapped
  // instance: it loads a fresh one rather than run in it.
  for (let i = 0; i < RELOADS && trapped.has(exports); i++) {
    exports = await runtime(get, share);
  }
  if (trapped.has(exports)) {
    throw new Error(`${JOB}: the module trapped in every instance it loaded`);
  }
  context.signal?.throwIfAborted();
  try {
    return job.run(exports, payload);
  } catch (error) {
    // A trap in any job type, not only the text jobs' packets: the instance
    // is dropped (`noteTrap`), and the job is refused with the first error.
    if (error instanceof WebAssembly.RuntimeError) {
      noteTrap(exports, error);
      throw new Error(`${JOB}: the module trapped (${error.message})`, {
        cause: error,
      });
    }
    throw error;
  } finally {
    // A refusal's memory counts too: a budget refusal can come after the
    // module grew by hundreds of megabytes.
    release(exports);
  }
}
