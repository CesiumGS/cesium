// CS-1941's instrument: what one tick's payload costs to hand from
// cesium-runtime's WebAssembly to 2.0's TypeScript two ways, as the
// runtime's own column views and as Apache Arrow's C Data Interface.
// `npx @cesium/dyno lab arrowCrossing`, or `dyno measure start lab
// arrowCrossing`; the design it serves is
// docs/design/arrow-and-geoarrow-for-runtime-payloads.md.
//
// The payload is the frames graph's placement rows (a 4×4 float64 matrix, a
// u8 status and a u32 revision per row), N rows a tick (N = 1, 16, 256,
// 4096). The module writes the same values in every arm; what differs is
// how the page finds them and gives them back. The arms, each one tick:
//
// - own: the runtime's own result, three column views (pointer, count,
//   kind, as crates/c's cr_column), checked and viewed in place, then
//   released with one call;
// - arrow, release by export: an ArrowArray tree (a struct of a fixed-size
//   list of float64, a u8 and a u32 child), walked, checked against the
//   schema read once before timing and viewed in place, then released
//   through an export that calls its release callback;
// - arrow, release by table: the same, with the release callback called
//   from the page through the module's function table;
// - arrow, schema each tick: the same, with the ArrowSchema exported, read
//   and released each tick too (what a consumer pays with no cached schema);
// - floor: one empty call into the module, timed once over many calls.
//
// The module is cesium-runtime's bench example `arrow_crossing_wasm` (in
// its math crate's examples), built, never committed. No Arrow library is
// used on either side: the C Data Interface is read here by hand, as the
// design note's reader would be.
//
// Test support: nothing under packages/ imports it.
import type { Harness } from "../lab/harness.ts";

/** Where the dev server serves the built module, from the repository's root. */
export const ARROW_CROSSING_WASM =
  "/cesium-runtime/target/wasm32-unknown-unknown/release/examples/arrow_crossing_wasm.wasm";

const BUILD =
  "cargo rustc --release --offline --locked --target wasm32-unknown-unknown -p cesium-math --example arrow_crossing_wasm -- -C link-arg=--export-table (in cesium-runtime/)";

/** Rows a tick. */
const TICK_SIZES = [1, 16, 256, 4096] as const;
/** Timed samples an arm (after one untimed warm-up). */
const SAMPLES = 9;
/** Rows a sample at every tick size, at least MIN_TICKS ticks. */
const ROWS_PER_SAMPLE = 1_048_576;
const MIN_TICKS = 256;
/** 2026-06-01T00:00:00Z as scene seconds since 1970, the first tick's time. */
const START_SECONDS = 1_780_272_000;
const TICK = 1 / 60;

interface Exports {
  memory: WebAssembly.Memory;
  __indirect_function_table?: WebAssembly.Table;
  arrow_crossing_init(): void;
  arrow_crossing_max_rows(): number;
  own_tick(count: number, seconds: number, tick: number): number;
  own_release(result: number): void;
  arrow_array_room(): number;
  arrow_schema_room(): number;
  arrow_moved_room(): number;
  arrow_tick(count: number, seconds: number, tick: number, out: number): number;
  arrow_release_array(array: number): void;
  arrow_schema(out: number): number;
  arrow_release_schema(schema: number): void;
}

/** Typed views over the module's memory, made again after it grows. */
class Memory {
  buffer: ArrayBuffer;
  u8: Uint8Array;
  u32: Uint32Array;
  i32: Int32Array;
  constructor(private readonly memory: WebAssembly.Memory) {
    this.buffer = memory.buffer;
    this.u8 = new Uint8Array(this.buffer);
    this.u32 = new Uint32Array(this.buffer);
    this.i32 = new Int32Array(this.buffer);
  }
  fresh(): this {
    if (this.memory.buffer !== this.buffer) {
      this.buffer = this.memory.buffer;
      this.u8 = new Uint8Array(this.buffer);
      this.u32 = new Uint32Array(this.buffer);
      this.i32 = new Int32Array(this.buffer);
    }
    return this;
  }
  /** An int64 at an 8-aligned address, as a number; refuses one past 2^32 − 1 (or −1). */
  i64(at: number): number {
    const lo = this.u32[at >>> 2]!;
    const hi = this.i32[(at >>> 2) + 1]!;
    if (hi === 0) {
      return lo;
    }
    if (hi === -1 && lo === 0xffffffff) {
      return -1;
    }
    throw new Error(`an int64 at ${at} is out of this reader's range`);
  }
  /** A struct of `size` bytes at `at`: aligned, inside the memory, not released. */
  checkStruct(at: number, size: number, release: number, what: string): void {
    if (
      at % STRUCT_ALIGN !== 0 ||
      at === 0 ||
      at + size > this.buffer.byteLength
    ) {
      throw new Error(`${what} struct is misaligned or past the memory`);
    }
    if (this.u32[(at + release) >>> 2] === 0) {
      throw new Error(`${what} struct is already released`);
    }
  }
  ptr(at: number): number {
    return this.u32[at >>> 2]!;
  }
  /** A NUL-terminated ASCII string (a format or a field's name). */
  cString(at: number): string {
    let end = at;
    while (end < this.u8.length && this.u8[end] !== 0) {
      end++;
    }
    if (end === this.u8.length) {
      throw new Error("a C string has no NUL");
    }
    return String.fromCharCode(...this.u8.subarray(at, end));
  }
}

// struct ArrowArray on wasm32: five int64s, then five 4-byte pointers.
const A_LENGTH = 0;
const A_NULL_COUNT = 8;
const A_OFFSET = 16;
const A_N_BUFFERS = 24;
const A_N_CHILDREN = 32;
const A_BUFFERS = 40;
const A_CHILDREN = 44;
const A_DICTIONARY = 48;
const A_RELEASE = 52;
// struct ArrowSchema on wasm32.
const S_FORMAT = 0;
const S_NAME = 4;
const S_METADATA = 8;
const S_FLAGS = 16;
const S_N_CHILDREN = 24;
const S_CHILDREN = 32;
const S_DICTIONARY = 36;
const S_RELEASE = 40;
/** Sizes of the two structs on wasm32, and their alignment. */
const A_SIZE = 64;
const S_SIZE = 48;
const STRUCT_ALIGN = 8;
/** ARROW_FLAG_NULLABLE: a schema that sets it allows nulls. */
const FLAG_NULLABLE = 2;

/** What the reader expects of an array: from the schema, before any tick. */
type Plan =
  | { kind: "struct"; names: string[]; children: Plan[] }
  | { kind: "fixed-list"; size: number; child: Plan }
  | { kind: "f64" }
  | { kind: "u8" }
  | { kind: "u32" };

const PRIMITIVES: Record<string, Plan> = {
  g: { kind: "f64" },
  C: { kind: "u8" },
  I: { kind: "u32" },
};

/** Reads an ArrowSchema into a plan; refuses anything this reader doesn't take. */
function readSchema(m: Memory, at: number): Plan {
  m.checkStruct(at, S_SIZE, S_RELEASE, "a schema");
  if (m.i64(at + S_FLAGS) & FLAG_NULLABLE) {
    throw new Error("a schema allows nulls, which this reader doesn't take");
  }
  const format = m.cString(m.ptr(at + S_FORMAT));
  m.cString(m.ptr(at + S_NAME));
  if (m.ptr(at + S_METADATA) !== 0 || m.ptr(at + S_DICTIONARY) !== 0) {
    throw new Error(`schema '${format}': metadata or a dictionary`);
  }
  const n = m.i64(at + S_N_CHILDREN);
  const kids = m.ptr(at + S_CHILDREN);
  const child = (i: number) => m.ptr(kids + i * 4);
  if (format === "+s") {
    const names: string[] = [];
    const children: Plan[] = [];
    for (let i = 0; i < n; i++) {
      names.push(m.cString(m.ptr(child(i) + S_NAME)));
      children.push(readSchema(m, child(i)));
    }
    return { kind: "struct", names, children };
  }
  if (format.startsWith("+w:")) {
    const size = Number(format.slice(3));
    if (!(Number.isInteger(size) && size > 0) || n !== 1) {
      throw new Error(
        `schema '${format}': not a fixed-size list this reader takes`,
      );
    }
    return { kind: "fixed-list", size, child: readSchema(m, child(0)) };
  }
  const plan = PRIMITIVES[format];
  if (!plan || n !== 0) {
    throw new Error(`schema '${format}': not a type this reader takes`);
  }
  return plan;
}

const WIDTH = { f64: 8, u8: 1, u32: 4 } as const;

/** One column's values, viewed in place. */
type View = Float64Array | Uint8Array | Uint32Array;

/**
 * Walks an ArrowArray against its plan, checking what a reader must before
 * it views memory (length, offset, nulls, buffer and child counts, bounds
 * and alignment), and pushes each leaf's values as a view in place.
 */
function readArray(
  m: Memory,
  at: number,
  plan: Plan,
  length: number,
  out: View[],
): void {
  m.checkStruct(at, A_SIZE, A_RELEASE, "an array");
  if (m.i64(at + A_LENGTH) !== length || m.i64(at + A_OFFSET) !== 0) {
    throw new Error("an array's length or offset isn't what its parent says");
  }
  if (m.ptr(at + A_DICTIONARY) !== 0) {
    throw new Error("an array has a dictionary its schema doesn't");
  }
  const buffers = m.ptr(at + A_BUFFERS);
  const nBuffers = m.i64(at + A_N_BUFFERS);
  const nChildren = m.i64(at + A_N_CHILDREN);
  // Non-nullable fields: no validity buffer and no nulls.
  if (m.ptr(buffers) !== 0 || m.i64(at + A_NULL_COUNT) !== 0) {
    throw new Error("an array has nulls its schema doesn't allow");
  }
  const kids = m.ptr(at + A_CHILDREN);
  switch (plan.kind) {
    case "struct":
      if (nBuffers !== 1 || nChildren !== plan.children.length) {
        throw new Error("a struct array's shape isn't its schema's");
      }
      for (let i = 0; i < nChildren; i++) {
        readArray(m, m.ptr(kids + i * 4), plan.children[i]!, length, out);
      }
      return;
    case "fixed-list":
      if (nBuffers !== 1 || nChildren !== 1) {
        throw new Error("a fixed-size list's shape isn't its schema's");
      }
      readArray(m, m.ptr(kids), plan.child, length * plan.size, out);
      return;
    default: {
      if (nBuffers !== 2 || nChildren !== 0) {
        throw new Error("a primitive array's shape isn't its schema's");
      }
      const width = WIDTH[plan.kind];
      const data = m.ptr(buffers + 4);
      if (data % width !== 0 || data + length * width > m.buffer.byteLength) {
        throw new Error("a buffer is misaligned or past the memory");
      }
      out.push(
        plan.kind === "f64"
          ? new Float64Array(m.buffer, data, length)
          : plan.kind === "u8"
            ? new Uint8Array(m.buffer, data, length)
            : new Uint32Array(m.buffer, data, length),
      );
    }
  }
}

/** The own result's column kinds (arrow_crossing_wasm.rs): float64, u8, u32. */
const OWN_KINDS: Record<number, keyof typeof WIDTH> = {
  2: "f64",
  3: "u8",
  4: "u32",
};
/** Values per row in each of the own result's columns. */
const OWN_LANES = [16, 1, 1] as const;

/** Reads the own result at `at`: checks each column, views it in place. */
function readOwn(m: Memory, at: number, rows: number, out: View[]): void {
  if (m.u32[at >>> 2] !== rows || m.u32[(at >>> 2) + 1] !== OWN_LANES.length) {
    throw new Error("the result's rows or columns aren't what was asked");
  }
  for (let k = 0; k < OWN_LANES.length; k++) {
    const c = (at >>> 2) + 2 + k * 3;
    const data = m.u32[c]!;
    const count = m.u32[c + 1]!;
    const kind = OWN_KINDS[m.u32[c + 2]!];
    if (!kind || count !== rows * OWN_LANES[k]!) {
      throw new Error("a column's kind or count isn't what was asked");
    }
    const width = WIDTH[kind];
    if (data % width !== 0 || data + count * width > m.buffer.byteLength) {
      throw new Error("a column is misaligned or past the memory");
    }
    out.push(
      kind === "f64"
        ? new Float64Array(m.buffer, data, count)
        : kind === "u8"
          ? new Uint8Array(m.buffer, data, count)
          : new Uint32Array(m.buffer, data, count),
    );
  }
}

/** A value from each view, so none goes unread. */
function consume(views: View[]): number {
  let acc = 0;
  for (const v of views) {
    acc += v[v.length - 1]!;
  }
  return acc;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Times `body` (`ticks` ticks) over SAMPLES samples; nanoseconds a tick, median. */
function time(
  ticks: number,
  body: () => void,
): { nsPerTick: number; spread: number } {
  body(); // warm-up, untimed
  const per: number[] = [];
  for (let s = 0; s < SAMPLES; s++) {
    const t0 = performance.now();
    body();
    per.push(((performance.now() - t0) * 1e6) / ticks);
  }
  const mid = median(per);
  return {
    nsPerTick: mid,
    spread: (Math.max(...per) - Math.min(...per)) / mid,
  };
}

interface Row {
  arm: string;
  rows: number;
  /** Nanoseconds a tick, median. */
  nsPerTick: number;
  /** (max − min) / median over the samples. */
  spread: number;
}

async function instantiate(): Promise<Exports> {
  const response = await fetch(ARROW_CROSSING_WASM, { cache: "no-store" });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.includes("wasm")) {
    throw new Error(
      `no module at ${ARROW_CROSSING_WASM} (${response.status}): build it with ${BUILD}`,
    );
  }
  const { instance } = await WebAssembly.instantiate(
    await response.arrayBuffer(),
  );
  const x = instance.exports as unknown as Exports;
  if (!x.__indirect_function_table) {
    throw new Error(
      `the module doesn't export its function table: build it with ${BUILD}`,
    );
  }
  x.arrow_crossing_init();
  return x;
}

async function runArrowCrossing(status: (text: string) => void) {
  const failures: string[] = [];
  const rows: Row[] = [];
  const run = { seconds: START_SECONDS, tick: 0, sink: 0 };

  status("Loading the module…");
  const x = await instantiate();
  const table = x.__indirect_function_table!;
  const m = new Memory(x.memory);
  const arrayRoom = x.arrow_array_room();
  const schemaRoom = x.arrow_schema_room();
  const movedRoom = x.arrow_moved_room();
  if (TICK_SIZES.at(-1)! > x.arrow_crossing_max_rows()) {
    throw new Error("the module takes fewer rows than the largest tick");
  }

  // The schema, read once, as a consumer that caches it does.
  if (x.arrow_schema(schemaRoom) !== 0) {
    throw new Error("the module refused the schema");
  }
  const plan = readSchema(m.fresh(), schemaRoom);
  x.arrow_release_schema(schemaRoom);
  if (m.fresh().ptr(schemaRoom + S_RELEASE) !== 0) {
    failures.push("the schema's release didn't mark it released");
  }

  /** Calls a base struct's release callback through the function table. */
  const releaseByTable = (at: number, field: number) => {
    const callback = m.fresh().ptr(at + field);
    if (callback === 0) {
      throw new Error("the struct is already released");
    }
    (table.get(callback) as (p: number) => void)(at);
  };

  // Agreement: both arms read the same values, and the protocol holds.
  {
    const n = TICK_SIZES.at(-1)!;
    const own: View[] = [];
    const res = x.own_tick(n, run.seconds, 7);
    readOwn(m.fresh(), res, n, own);
    const ownValues = own.map((v) => Array.from(v));
    x.own_release(res);
    const arrow: View[] = [];
    if (x.arrow_tick(n, run.seconds, 7, arrayRoom) !== 0) {
      throw new Error("the module refused the agreement tick");
    }
    readArray(m.fresh(), arrayRoom, plan, n, arrow);
    if (x.arrow_tick(n, run.seconds, 7, arrayRoom) === 0) {
      failures.push("the module exported a tick while the last was unreleased");
    }
    const same = arrow.every(
      (v, k) =>
        v.length === ownValues[k]!.length &&
        v.every((value, i) => Object.is(value, ownValues[k]![i])),
    );
    if (!same) {
      failures.push("the own result and the ArrowArray read different values");
    }
    releaseByTable(arrayRoom, A_RELEASE);
    if (m.fresh().ptr(arrayRoom + A_RELEASE) !== 0) {
      failures.push("the array's release didn't mark it released");
    }
  }

  // Moving a child array: a consumer moves child 0 out of the base, releases
  // the base, and the module's next tick runs. The moved child must still
  // read its own tick's values (the next tick is refused while it is live),
  // and releasing it frees the module for the next tick.
  {
    const n = 16;
    const seconds = run.seconds + 5;
    if (x.arrow_tick(n, seconds, 9, arrayRoom) !== 0) {
      throw new Error("the module refused the moving-child tick");
    }
    const kids = m.fresh().ptr(arrayRoom + A_CHILDREN);
    const child = m.ptr(kids);
    m.u8.copyWithin(movedRoom, child, child + A_SIZE);
    m.u32[(child + A_RELEASE) >>> 2] = 0; // the move marks the source released
    releaseByTable(arrayRoom, A_RELEASE);
    if (x.arrow_tick(n, seconds + 1, 10, arrayRoom) === 0) {
      failures.push("the module exported a tick while a moved child was live");
      releaseByTable(arrayRoom, A_RELEASE);
    }
    const moved: View[] = [];
    if (plan.kind !== "struct") {
      throw new Error("the schema's root isn't a struct");
    }
    readArray(m.fresh(), movedRoom, plan.children[0]!, n, moved);
    const matrix = moved[0] as Float64Array;
    let intact = matrix.length === n * 16;
    for (let i = 0; intact && i < n; i++) {
      for (let k = 0; k < 16; k++) {
        intact = intact && matrix[i * 16 + k] === seconds + i + k;
      }
    }
    if (!intact) {
      failures.push("a moved child array didn't keep its own tick's values");
    }
    releaseByTable(movedRoom, A_RELEASE);
    if (x.arrow_tick(n, seconds + 2, 11, arrayRoom) !== 0) {
      failures.push(
        "the module refused a tick after the moved child's release",
      );
    } else {
      releaseByTable(arrayRoom, A_RELEASE);
    }
  }

  // The floor: an empty call, the same at every tick size, so it is timed
  // once, over enough calls for the page's clock.
  status("An empty call…");
  rows.push({
    arm: "floor",
    rows: 0,
    ...time(ROWS_PER_SAMPLE, () => {
      let acc = 0;
      for (let t = 0; t < ROWS_PER_SAMPLE; t++) {
        acc += x.arrow_crossing_max_rows();
      }
      run.sink += acc;
    }),
  });

  for (const n of TICK_SIZES) {
    const ticks = Math.max(MIN_TICKS, ROWS_PER_SAMPLE / n);
    const views: View[] = [];

    status(`${n} rows a tick: the runtime's own columns…`);
    rows.push({
      arm: "own",
      rows: n,
      ...time(ticks, () => {
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          const res = x.own_tick(n, run.seconds, ++run.tick);
          if (res === 0) {
            throw new Error("the module refused a tick");
          }
          views.length = 0;
          readOwn(m.fresh(), res, n, views);
          run.sink += consume(views);
          x.own_release(res);
        }
      }),
    });

    status(`${n} rows a tick: Arrow, released by an export…`);
    rows.push({
      arm: "arrow-release-export",
      rows: n,
      ...time(ticks, () => {
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          if (x.arrow_tick(n, run.seconds, ++run.tick, arrayRoom) !== 0) {
            throw new Error("the module refused a tick");
          }
          views.length = 0;
          readArray(m.fresh(), arrayRoom, plan, n, views);
          run.sink += consume(views);
          x.arrow_release_array(arrayRoom);
        }
      }),
    });

    status(`${n} rows a tick: Arrow, released through the table…`);
    rows.push({
      arm: "arrow-release-table",
      rows: n,
      ...time(ticks, () => {
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          if (x.arrow_tick(n, run.seconds, ++run.tick, arrayRoom) !== 0) {
            throw new Error("the module refused a tick");
          }
          views.length = 0;
          readArray(m.fresh(), arrayRoom, plan, n, views);
          run.sink += consume(views);
          releaseByTable(arrayRoom, A_RELEASE);
        }
      }),
    });

    status(`${n} rows a tick: Arrow, with its schema each tick…`);
    rows.push({
      arm: "arrow-schema-each-tick",
      rows: n,
      ...time(ticks, () => {
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          if (x.arrow_schema(schemaRoom) !== 0) {
            throw new Error("the module refused the schema");
          }
          const fresh = readSchema(m.fresh(), schemaRoom);
          releaseByTable(schemaRoom, S_RELEASE);
          if (x.arrow_tick(n, run.seconds, ++run.tick, arrayRoom) !== 0) {
            throw new Error("the module refused a tick");
          }
          views.length = 0;
          readArray(m.fresh(), arrayRoom, fresh, n, views);
          run.sink += consume(views);
          releaseByTable(arrayRoom, A_RELEASE);
        }
      }),
    });
  }

  return {
    crossOriginIsolated: globalThis.crossOriginIsolated,
    samples: SAMPLES,
    rows,
    sink: Number.isFinite(run.sink),
    failures,
  };
}

type Result = Awaited<ReturnType<typeof runArrowCrossing>>;

/** The summary table, built with DOM methods (no markup from data). */
function render(table: HTMLTableElement, result: Result): void {
  const head = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const label of ["Arm", "Rows", "ns a tick (median)", "Spread"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    hr.append(th);
  }
  head.append(hr);
  const body = document.createElement("tbody");
  for (const row of result.rows) {
    const tr = document.createElement("tr");
    for (const text of [
      row.arm,
      row.rows.toLocaleString("en-US"),
      row.nsPerTick.toFixed(1),
      `${(row.spread * 100).toFixed(0)}%`,
    ]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    body.append(tr);
  }
  table.replaceChildren(head, body);
}

export const harness: Harness = {
  mount(root) {
    const title = document.createElement("h1");
    title.textContent =
      "One tick's payload: the runtime's own columns and Arrow's C Data Interface";
    const note = document.createElement("p");
    note.textContent = `The frames graph's placement rows (a 4×4 float64 matrix, a u8 status and a u32 revision per row) handed from cesium-runtime's WebAssembly to this page each tick, as the runtime's own column views and as an Arrow C Data Interface array with its release callback. Each figure is the median of ${SAMPLES} samples, in nanoseconds a tick.`;
    const statusLine = document.createElement("p");
    statusLine.className = "status";
    statusLine.setAttribute("role", "status");
    const table = document.createElement("table");
    root.append(title, note, statusLine, table);
    const status = (text: string): void => {
      statusLine.textContent = text;
    };
    return {
      run: async () => {
        const result = await runArrowCrossing(status);
        render(table, result);
        status(
          result.failures.length === 0
            ? "Done."
            : `Done, with problems: ${result.failures.join("; ")}`,
        );
        return result;
      },
    };
  },
};
