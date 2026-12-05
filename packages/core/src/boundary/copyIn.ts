/**
 * The trust boundary (CS-1188, docs/design/trust-boundary.md): one way in
 * for a value handed over by host-registered code. `copyIn` reads a value
 * once, by a schema (`schema.ts`), into a copy the engine owns, or refuses
 * it with fixed text; `inlet` wraps a seam's function so its body sees only
 * copies.
 *
 * - **Read once.** A record: one `Reflect.ownKeys`, every key checked
 *   before any is read, then one descriptor read per key; an accessor is
 *   refused without being called. An array: `Array.isArray`, one read of
 *   `length`, bounded, then one descriptor read per index; never `ownKeys`,
 *   which allocates by the length. Only own fields count.
 * - **Typed arrays by intrinsics.** The intrinsic `Symbol.toStringTag`
 *   getter brands one (a proxy or a look-alike has none), the intrinsic
 *   `length` getter sizes it, and the copy is `new <Type>(n)` filled by the
 *   intrinsic `set`: never `slice`, `map` or `from`, which consult
 *   `Symbol.species` and run a subclass's code.
 * - **Bounded work.** Every length is checked against its bound before
 *   anything is allocated by it, and a call reads at most `MAX_NODES`
 *   entries, fields and keys in all. Every typed array and `ArrayBuffer`
 *   is charged its bytes against the call's byte budget (its inlet's
 *   outcome's `bytes`), and every string and dictionary key 2 bytes per
 *   UTF-16 code unit, in one unit (CS-1049's rule 9). No typed array or
 *   buffer is allocated until the whole value was read and charged: one
 *   buffer handed over many times, or many views over one, is charged each
 *   time, so aliasing can't multiply a bound, and a refusal costs no copy.
 *   A tagged case with an outcome of its own charges against the lesser of
 *   its own `bytes` and what the call has left. An inlet whose outcome
 *   says `room` (a sink's `put`) also charges against the room left in
 *   the shared memory budget, read before its copy and again after it.
 * - **Plain objects only.** A record, a dictionary or plain data is an
 *   object whose prototype is `Object.prototype` or null, or one no
 *   intrinsic brand claims; a `Date`, a `Map`, a `Set`, a `DataView`, a
 *   shared buffer, a `RegExp`, an `Error` or a boxed primitive is refused,
 *   never copied as `{}`.
 * - **Fixed text.** A refusal's message is `<inlet>: <path> <rule>.`, the
 *   path from the schema (`[*]` for any index or key) and the rule from
 *   `RULES`. A value read, or thrown by a trap, never reaches it.
 *
 * Nothing here names a seam: each brings its own schema table.
 */
import {
  UNKNOWN,
  type InletSpec,
  type RecordSchema,
  type Schema,
  type TypedArrayType,
} from "./schema.ts";

// ---------------------------------------------------------------------------
// Intrinsics, taken once at load: no later change to a global reaches them.

const { apply, ownKeys, getOwnPropertyDescriptor, defineProperty } = Reflect;
const isArrayIntrinsic = Array.isArray;
const isInteger = Number.isInteger;
const isFiniteNumber = Number.isFinite;

/** An intrinsic function, called with `apply`. */
type Intrinsic = (this: unknown, ...args: unknown[]) => unknown;

function getterOf(target: object, key: PropertyKey): Intrinsic {
  const get = getOwnPropertyDescriptor(target, key)?.get as
    Intrinsic | undefined;
  if (get === undefined) {
    throw new Error("the trust boundary: an intrinsic getter is missing.");
  }
  return get;
}

const TYPED_ARRAY_PROTOTYPE = Object.getPrototypeOf(
  Uint8Array.prototype,
) as object;
const TAG_OF = getterOf(TYPED_ARRAY_PROTOTYPE, Symbol.toStringTag);
const LENGTH_OF = getterOf(TYPED_ARRAY_PROTOTYPE, "length");
const BUFFER_OF = getterOf(TYPED_ARRAY_PROTOTYPE, "buffer");
const SET_INTO = (TYPED_ARRAY_PROTOTYPE as { set: unknown }).set as Intrinsic;
const BYTE_LENGTH_OF = getterOf(ArrayBuffer.prototype, "byteLength");
const DETACHED_OF = getOwnPropertyDescriptor(ArrayBuffer.prototype, "detached")
  ?.get as Intrinsic | undefined;
const Uint8ArrayIntrinsic = Uint8Array;
const ArrayBufferIntrinsic = ArrayBuffer;

/**
 * What claims an object as exotic: intrinsic brand checks, each a call that
 * throws for anything without its internal slot (a proxy included) and
 * runs none of the value's code. With its arguments.
 */
const EXOTIC: readonly (readonly [Intrinsic, readonly unknown[]])[] = [
  [Date.prototype.getTime as Intrinsic, []],
  [getterOf(Map.prototype, "size"), []],
  [getterOf(Set.prototype, "size"), []],
  [WeakMap.prototype.has as Intrinsic, [{}]],
  [WeakSet.prototype.has as Intrinsic, [{}]],
  [getterOf(DataView.prototype, "byteLength"), []],
  [BYTE_LENGTH_OF, []],
  ...(typeof SharedArrayBuffer === "function"
    ? [[getterOf(SharedArrayBuffer.prototype, "byteLength"), []] as const]
    : []),
  [getterOf(RegExp.prototype, "source"), []],
  [Number.prototype.valueOf as Intrinsic, []],
  [String.prototype.valueOf as Intrinsic, []],
  [Boolean.prototype.valueOf as Intrinsic, []],
  [Symbol.prototype.valueOf as Intrinsic, []],
  [BigInt.prototype.valueOf as Intrinsic, []],
];
const isErrorIntrinsic = (
  Error as unknown as { isError?: (value: unknown) => boolean }
).isError;
const OBJECT_PROTOTYPE = Object.prototype;
const { getPrototypeOf } = Reflect;

type TypedArrayConstructor = new (length: number) => object;

/** Each element type's constructor, in this realm. */
const CONSTRUCTORS: Readonly<Record<TypedArrayType, TypedArrayConstructor>> =
  Object.freeze({
    __proto__: null,
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    BigInt64Array,
    BigUint64Array,
  } as unknown as Record<TypedArrayType, TypedArrayConstructor>);

/** Each element type's bytes per element. */
const BYTES_PER_ELEMENT: Readonly<Record<TypedArrayType, number>> =
  Object.freeze(
    Object.fromEntries(
      Object.entries(CONSTRUCTORS).map(([type, constructor]) => [
        type,
        (constructor as unknown as { BYTES_PER_ELEMENT: number })
          .BYTES_PER_ELEMENT,
      ]),
    ) as Record<TypedArrayType, number>,
  );

/** Its element type, if `value` is a real typed array; undefined for anything else, a proxy or a look-alike included. */
export function typedArrayType(value: unknown): TypedArrayType | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  return apply(TAG_OF, value, []) as TypedArrayType | undefined;
}

/** Whether `buffer` (an `ArrayBuffer`, or a shared one, which never detaches) is detached. */
function detached(buffer: object): boolean {
  if (DETACHED_OF === undefined) {
    return false; // the copy's `set` throws on one instead
  }
  try {
    return apply(DETACHED_OF, buffer, []) === true;
  } catch {
    return false; // a SharedArrayBuffer
  }
}

// ---------------------------------------------------------------------------
// Refusals: fixed text

/** Why a value is refused: each a fixed phrase. */
export const RULES = Object.freeze({
  type: "has the wrong type",
  unknown: "has a field it doesn't take",
  missing: "lacks a field it needs",
  accessor: "is an accessor, not data",
  bound: "is longer than its bound",
  room: "doesn't fit the shared memory budget beside what every source holds",
  range: "is out of range",
  value: "isn't one of the values it takes",
  hole: "has a hole",
  depth: "nests deeper than its bound",
  unreadable: "can't be read",
  detached: "is detached",
} as const);

/** A refusal's rule. */
export type Rule = keyof typeof RULES;

/**
 * A value the boundary refused. Its message is `<inlet>: <path> <rule>.`,
 * all of it the engine's: the path from the schema, the rule from `RULES`.
 * It has no `cause`.
 */
export class BoundaryRefusal extends TypeError {
  constructor(
    readonly inlet: string,
    readonly path: string,
    readonly rule: Rule,
  ) {
    super(`${inlet}: ${path} ${RULES[rule]}.`);
  }
}

/** Thrown inside a copy, made a `BoundaryRefusal` at its top: no stack is taken per refusal. */
class Refused {
  constructor(
    readonly path: string,
    readonly rule: Rule,
  ) {}
}

/** Most entries, fields and keys one call reads, all nesting together. */
export const MAX_NODES = 1 << 22;

/** Most elements a typed array or bytes an `ArrayBuffer` in `structured` data may have. */
export const MAX_STRUCTURED_ELEMENTS = 1 << 28;

interface Context {
  nodes: number;
  /** Bytes it may still copy: typed arrays and buffers, and strings at 2 bytes per UTF-16 code unit. */
  bytes: number;
  /**
   * Bytes its own bound allows beyond `bytes`, when the room left in the
   * shared memory budget is what limits it (`InletOptions.room`): a charge
   * past `bytes` but within this is refused as `room`, not `bound`.
   */
  slack: number;
  /** What it copies once the walk is done. */
  readonly pending: Pending[];
}

/**
 * A typed array or `ArrayBuffer` read and charged, copied once the whole
 * value was: `holder[key]` gets the copy (no holder: it is the value).
 */
class Pending {
  /** Every pending copy: told apart by a WeakSet, which runs no trap of a value (`instanceof` would). */
  static readonly made = new WeakSet<object>();
  static is(value: unknown): value is Pending {
    return (
      typeof value === "object" && value !== null && Pending.made.has(value)
    );
  }
  holder: object | undefined;
  key = "";
  out: object | undefined;
  constructor(
    /** Its element type; undefined for an `ArrayBuffer`. */
    readonly type: TypedArrayType | undefined,
    readonly source: object,
    readonly length: number,
    readonly path: string,
  ) {
    Pending.made.add(this);
  }
}

/** Bytes a string is charged: 2 per UTF-16 code unit. */
export const STRING_UNIT_BYTES = 2;

/** Charges `bytes` against the call's budget, before anything is allocated. */
function charge(context: Context, path: string, bytes: number): void {
  if (!(bytes <= context.bytes)) {
    throw new Refused(
      path,
      bytes <= context.bytes + context.slack ? "room" : "bound",
    );
  }
  context.bytes -= bytes;
}

function count(context: Context, path: string): void {
  if (++context.nodes > MAX_NODES) {
    throw new Refused(path, "bound");
  }
}

// ---------------------------------------------------------------------------
// Reads: every one that can run the value's code sits in a try

function keysOf(value: object, path: string): (string | symbol)[] {
  try {
    return ownKeys(value);
  } catch {
    throw new Refused(path, "unreadable");
  }
}

/** `key`'s own value on `value`: one descriptor read; an accessor, a hidden field (unless `hidden`, as an array's `length` is) or none refused. */
function dataOf(
  value: object,
  key: string,
  path: string,
  absent: Rule,
  hidden: boolean = false,
): unknown {
  let descriptor: PropertyDescriptor | undefined;
  try {
    descriptor = getOwnPropertyDescriptor(value, key);
  } catch {
    throw new Refused(path, "unreadable");
  }
  if (descriptor === undefined) {
    throw new Refused(path, absent);
  }
  if (!("value" in descriptor)) {
    throw new Refused(path, "accessor");
  }
  if (!hidden && descriptor.enumerable !== true) {
    throw new Refused(path, "unknown");
  }
  return descriptor.value;
}

function isArray(value: object, path: string): boolean {
  try {
    return isArrayIntrinsic(value);
  } catch {
    throw new Refused(path, "unreadable"); // a revoked proxy
  }
}

/** Whether `value` is an object a record or dictionary may be: not an array, a typed array or a function. */
function isRecordLike(value: unknown, path: string): value is object {
  return (
    typeof value === "object" &&
    value !== null &&
    !isArray(value, path) &&
    typedArrayType(value) === undefined
  );
}

/**
 * Whether `value`, record-like, is exotic: its prototype (read once) isn't
 * `Object.prototype` or null, and an intrinsic brand claims it.
 */
function exotic(value: object, path: string): boolean {
  let prototype: object | null;
  try {
    prototype = getPrototypeOf(value);
  } catch {
    throw new Refused(path, "unreadable");
  }
  if (prototype === OBJECT_PROTOTYPE || prototype === null) {
    return false;
  }
  if (isErrorIntrinsic?.(value) === true) {
    return true;
  }
  for (const [brand, args] of EXOTIC) {
    try {
      apply(brand, value, args);
      return true;
    } catch {
      // not this brand
    }
  }
  return false;
}

/** A new own, enumerable field: `__proto__` stays a key, never a prototype. */
function define(out: object, key: string, value: unknown): void {
  defineProperty(out, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/** `define`, noting where a pending copy goes. */
function place(out: object, key: string, value: unknown): void {
  define(out, key, value);
  if (Pending.is(value)) {
    value.holder = out;
    value.key = key;
  }
}

// ---------------------------------------------------------------------------
// The copy

function copy(
  schema: Schema,
  value: unknown,
  path: string,
  context: Context,
): unknown {
  switch (schema.type) {
    case "string":
      if (typeof value !== "string") {
        throw new Refused(path, "type");
      }
      if (schema.max !== undefined && value.length > schema.max) {
        throw new Refused(path, "bound");
      }
      charge(context, path, value.length * STRING_UNIT_BYTES);
      if (
        (schema.nonEmpty && value.length === 0) ||
        (schema.values !== undefined && !schema.values.includes(value))
      ) {
        throw new Refused(path, "value");
      }
      return value;
    case "number":
      if (typeof value !== "number") {
        throw new Refused(path, "type");
      }
      if (
        (schema.finite && !isFiniteNumber(value)) ||
        (schema.integer && !isInteger(value)) ||
        (schema.min !== undefined && !(value >= schema.min)) ||
        (schema.max !== undefined && !(value <= schema.max))
      ) {
        throw new Refused(path, "range");
      }
      return value;
    case "boolean":
      if (typeof value !== "boolean") {
        throw new Refused(path, "type");
      }
      return value;
    case "bigint":
      if (typeof value !== "bigint") {
        throw new Refused(path, "type");
      }
      if (
        (schema.min !== undefined && value < schema.min) ||
        (schema.max !== undefined && value > schema.max)
      ) {
        throw new Refused(path, "range");
      }
      return value;
    case "literal":
      if (value !== schema.value) {
        throw new Refused(path, "value");
      }
      return value;
    case "undefined":
      if (value !== undefined) {
        throw new Refused(path, "type");
      }
      return value;
    case "null":
      if (value !== null) {
        throw new Refused(path, "type");
      }
      return value;
    case "function":
      if (typeof value !== "function") {
        throw new Refused(path, "type");
      }
      return value; // code: called later by contract, never read as data
    case "brand":
      if (
        (typeof value !== "object" && typeof value !== "function") ||
        value === null ||
        !schema.check(value)
      ) {
        throw new Refused(path, "type");
      }
      return value;
    case "array":
      return copyArray(value, path, schema.max, context, (entry) =>
        copy(schema.of, entry, `${path}[*]`, context),
      );
    case "typedArray":
      return copyTypedArray(value, path, schema.types, schema.max, context);
    case "arrayBuffer":
      return copyArrayBuffer(value, path, schema.max, context);
    case "record":
      if (!isRecordLike(value, path) || exotic(value, path)) {
        throw new Refused(path, "type");
      }
      return copyRecord(schema, value, keysOf(value, path), path, context);
    case "dictionary":
      return copyDictionary(value, path, schema.max, context, (entry) =>
        copy(schema.of, entry, `${path}[*]`, context),
      );
    case "tagged":
      return copyTagged(schema, value, path, context);
    case "oneOf": {
      for (const option of schema.of) {
        if (matches(option, value, path)) {
          return copy(option, value, path, context);
        }
      }
      throw new Refused(path, "type");
    }
    case "plain":
      return copyData(value, path, schema.depth, context, false);
    case "structured":
      return copyData(value, path, schema.depth, context, true);
  }
}

/** Whether `value` is of `schema`'s type, read without running any of its code: what `oneOf` picks by. */
function matches(schema: Schema, value: unknown, path: string): boolean {
  switch (schema.type) {
    case "string":
    case "number":
    case "boolean":
    case "bigint":
    case "undefined":
    case "function":
      return typeof value === schema.type;
    case "literal":
      return value === schema.value;
    case "null":
      return value === null;
    case "brand":
      return typeof value === "object" && value !== null && schema.check(value);
    case "array":
      return (
        typeof value === "object" && value !== null && isArray(value, path)
      );
    case "typedArray": {
      const type = typedArrayType(value);
      return type !== undefined && schema.types.includes(type);
    }
    case "arrayBuffer":
      return byteLengthOf(value) !== undefined;
    case "record":
    case "dictionary":
    case "tagged":
      return isRecordLike(value, path);
    case "oneOf":
      return schema.of.some((option) => matches(option, value, path));
    case "plain":
    case "structured":
      return true;
  }
}

function copyArray(
  value: unknown,
  path: string,
  max: number,
  context: Context,
  entry: (value: unknown) => unknown,
): unknown[] {
  if (typeof value !== "object" || value === null || !isArray(value, path)) {
    throw new Refused(path, "type");
  }
  // Its length, read once, bounded before anything is read by it.
  const length = dataOf(value, "length", path, "unreadable", true); // never enumerable
  if (typeof length !== "number" || !isInteger(length) || length < 0) {
    throw new Refused(path, "unreadable");
  }
  if (length > max) {
    throw new Refused(path, "bound");
  }
  const out: unknown[] = [];
  for (let i = 0; i < length; i++) {
    count(context, path);
    place(
      out,
      String(i),
      entry(dataOf(value, String(i), `${path}[*]`, "hole")),
    );
  }
  return out;
}

/** A typed array, read and charged now, copied once the whole value is (`fill`). */
function copyTypedArray(
  value: unknown,
  path: string,
  types: readonly TypedArrayType[],
  max: number,
  context: Context,
): Pending {
  const type = typedArrayType(value);
  if (type === undefined || !types.includes(type)) {
    throw new Refused(path, "type");
  }
  const array = value as object;
  if (detached(apply(BUFFER_OF, array, []) as object)) {
    throw new Refused(path, "detached");
  }
  const length = apply(LENGTH_OF, array, []) as number;
  if (length > max) {
    throw new Refused(path, "bound");
  }
  charge(context, path, length * BYTES_PER_ELEMENT[type]);
  const pending = new Pending(type, array, length, path);
  context.pending.push(pending);
  return pending;
}

function byteLengthOf(value: unknown): number | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  try {
    return apply(BYTE_LENGTH_OF, value, []) as number;
  } catch {
    return undefined; // not an ArrayBuffer: a proxy, a shared one, a look-alike
  }
}

/** An `ArrayBuffer`, read and charged now, copied once the whole value is (`fill`). */
function copyArrayBuffer(
  value: unknown,
  path: string,
  max: number,
  context: Context,
): Pending {
  const length = byteLengthOf(value);
  if (length === undefined) {
    throw new Refused(path, "type");
  }
  if (detached(value as object)) {
    throw new Refused(path, "detached");
  }
  if (length > max) {
    throw new Refused(path, "bound");
  }
  charge(context, path, length);
  const pending = new Pending(undefined, value as object, length, path);
  context.pending.push(pending);
  return pending;
}

/**
 * Copies every pending typed array and buffer, the whole value having
 * been read and charged. One whose length or buffer changed during the
 * call (a trap ran in between) is refused.
 */
function fill(context: Context): void {
  for (const p of context.pending) {
    let out: object;
    if (p.type !== undefined) {
      if (
        detached(apply(BUFFER_OF, p.source, []) as object) ||
        apply(LENGTH_OF, p.source, []) !== p.length
      ) {
        throw new Refused(p.path, "unreadable");
      }
      out = new CONSTRUCTORS[p.type](p.length);
      if (p.length > 0) {
        try {
          apply(SET_INTO, out, [p.source]);
        } catch {
          throw new Refused(p.path, "detached");
        }
      }
    } else {
      if (detached(p.source) || byteLengthOf(p.source) !== p.length) {
        throw new Refused(p.path, "unreadable");
      }
      out = new ArrayBufferIntrinsic(p.length);
      if (p.length > 0) {
        try {
          apply(SET_INTO, new Uint8ArrayIntrinsic(out as ArrayBuffer), [
            new Uint8ArrayIntrinsic(p.source as ArrayBuffer),
          ]);
        } catch {
          throw new Refused(p.path, "detached");
        }
      }
    }
    p.out = out;
    if (p.holder !== undefined) {
      define(p.holder, p.key, out);
    }
  }
}

/** `value`'s fields by `schema`, its own keys already read once (`keys`): each checked, then each read once. */
function copyRecord(
  schema: RecordSchema,
  value: object,
  keys: readonly (string | symbol)[],
  path: string,
  context: Context,
  known?: { readonly key: string; readonly value: unknown },
): object {
  for (const key of keys) {
    if (typeof key !== "string" || !Object.hasOwn(schema.fields, key)) {
      throw new Refused(path, "unknown");
    }
  }
  const out = {};
  for (const key of keys as string[]) {
    count(context, path);
    const field = schema.fields[key]!;
    const where = `${path}.${key}`;
    const read =
      known !== undefined && key === known.key
        ? known.value
        : dataOf(value, key, where, "unreadable");
    if (read === undefined && field.optional) {
      continue;
    }
    place(out, key, copy(field.schema, read, where, context));
  }
  for (const [name, field] of Object.entries(schema.fields)) {
    if (!field.optional && !Object.hasOwn(out, name)) {
      throw new Refused(`${path}.${name}`, "missing");
    }
  }
  return out;
}

function copyTagged(
  schema: Extract<Schema, { type: "tagged" }>,
  value: unknown,
  path: string,
  context: Context,
): unknown {
  // Open: a value without a tag it knows (not a record, no tag, a tag
  // that isn't one of its strings) is `UNKNOWN`, not refused.
  if (!isRecordLike(value, path) || exotic(value, path)) {
    if (schema.open) {
      return UNKNOWN;
    }
    throw new Refused(path, "type");
  }
  const keys = keysOf(value, path);
  const where = `${path}.${schema.tag}`;
  if (!keys.includes(schema.tag)) {
    if (schema.open) {
      return UNKNOWN;
    }
    throw new Refused(where, "missing");
  }
  const tag = dataOf(value, schema.tag, where, "unreadable");
  if (typeof tag !== "string" || !Object.hasOwn(schema.cases, tag)) {
    if (schema.open) {
      return UNKNOWN;
    }
    throw new Refused(where, "value");
  }
  const record = schema.cases[tag]!;
  const known = { key: schema.tag, value: tag };
  const share = record.outcome?.bytes;
  if (share === undefined || share >= context.bytes + context.slack) {
    return copyRecord(record, value, keys, path, context, known);
  }
  // Its own share of the call's budget: what it spends comes off both. The
  // room, when less, still limits it, and past its share is its bound.
  const { bytes: left, slack } = context;
  const start = Math.min(share, left);
  context.bytes = start;
  context.slack = share - start;
  try {
    return copyRecord(record, value, keys, path, context, known);
  } finally {
    context.bytes = left - (start - context.bytes);
    context.slack = slack;
  }
}

function copyDictionary(
  value: unknown,
  path: string,
  max: number,
  context: Context,
  entry: (value: unknown) => unknown,
): object {
  if (!isRecordLike(value, path) || exotic(value, path)) {
    throw new Refused(path, "type");
  }
  const keys = keysOf(value, path);
  if (keys.length > max) {
    throw new Refused(path, "bound");
  }
  for (const key of keys) {
    if (typeof key !== "string") {
      throw new Refused(path, "unknown");
    }
  }
  const out = {};
  for (const key of keys as string[]) {
    count(context, path);
    charge(context, `${path}[*]`, key.length * STRING_UNIT_BYTES);
    place(out, key, entry(dataOf(value, key, `${path}[*]`, "unreadable")));
  }
  return out;
}

/**
 * `plain` (JSON-shaped: strings, numbers, booleans, null, arrays and
 * records of them) or `structured` (also typed arrays, `ArrayBuffer`s,
 * bigints and `undefined`): a deep copy, `depth` levels at most. Every
 * nested value's path is `path`'s, so the messages stay a closed set.
 */
function copyData(
  value: unknown,
  path: string,
  depth: number,
  context: Context,
  structured: boolean,
): unknown {
  switch (typeof value) {
    case "string":
      charge(context, path, value.length * STRING_UNIT_BYTES);
      return value;
    case "number":
    case "boolean":
      return value;
    case "bigint":
    case "undefined":
      if (structured) {
        return value;
      }
      throw new Refused(path, "type");
    case "object":
      break;
    default:
      throw new Refused(path, "type");
  }
  if (value === null) {
    return null;
  }
  if (structured) {
    if (typedArrayType(value) !== undefined) {
      return copyTypedArray(
        value,
        path,
        Object.keys(CONSTRUCTORS) as TypedArrayType[],
        MAX_STRUCTURED_ELEMENTS,
        context,
      );
    }
    if (byteLengthOf(value) !== undefined) {
      return copyArrayBuffer(value, path, MAX_STRUCTURED_ELEMENTS, context);
    }
  } else if (typedArrayType(value) !== undefined) {
    throw new Refused(path, "type");
  }
  if (depth <= 0) {
    throw new Refused(path, "depth");
  }
  const nested = (entry: unknown) =>
    copyData(entry, path, depth - 1, context, structured);
  return isArray(value, path)
    ? copyArray(value, path, MAX_NODES, context, nested)
    : copyDictionary(value, path, MAX_NODES, context, nested);
}

// ---------------------------------------------------------------------------
// The API

/**
 * A copy of `value` the engine owns, read once by `schema`, or a
 * `BoundaryRefusal` naming `inlet` and a path from `root`. An open
 * `tagged` schema gives `UNKNOWN` for a value with no tag it knows.
 * `bytes` is the most it copies (its inlet's outcome's `bytes`): typed
 * arrays and `ArrayBuffer`s their bytes, strings and dictionary keys 2
 * bytes per UTF-16 code unit, each charged as it is read; typed arrays and
 * buffers are allocated only once the whole value was read and charged.
 */
export function copyIn<T = unknown>(
  schema: Schema,
  value: unknown,
  inlet: string,
  root: string,
  bytes: number,
): T {
  return copyInCharged<T>(schema, value, inlet, root, bytes).value;
}

/**
 * `copyIn`, with the bytes the copy was charged. `room`, when less than
 * `bytes`, is the most it copies instead: a copy past it but within `bytes`
 * is refused as `<inlet>: <root> doesn't fit the shared memory budget…`,
 * at its root, since what ran out is the budget every source shares, not
 * any one node's bound (CS-1784).
 */
export function copyInCharged<T = unknown>(
  schema: Schema,
  value: unknown,
  inlet: string,
  root: string,
  bytes: number,
  room?: number,
): { readonly value: T; readonly charged: number } {
  const limit = room !== undefined && room < bytes ? Math.max(0, room) : bytes;
  try {
    const context: Context = {
      nodes: 0,
      bytes: limit,
      slack: bytes - limit,
      pending: [],
    };
    const copied = copy(schema, value, root, context);
    fill(context);
    return {
      value: (Pending.is(copied) ? copied.out : copied) as T,
      charged: limit - context.bytes,
    };
  } catch (error) {
    if (error instanceof Refused) {
      throw error.rule === "room"
        ? new BoundaryRefusal(inlet, root, "room")
        : new BoundaryRefusal(inlet, error.path, error.rule);
    }
    throw error;
  }
}

/** Every function `inlet` made, with the spec it was made from. */
const INLETS = new WeakMap<object, InletSpec>();

/** What `inlet` does besides copying in. */
export interface InletOptions<R> {
  /**
   * Where a refusal goes when its outcome isn't a throw to the caller (a
   * push becomes an invalidation of everything); default: thrown.
   */
  readonly refused?: (refusal: BoundaryRefusal) => R;
  /**
   * Why its container has ended (`"the content is destroyed"`), or
   * undefined while it lives. Once it has, a call does what the root's
   * `afterEnd` says, before any argument is read: `drop` returns
   * undefined, `throw` and `never` throw `<inlet>: <why>.`
   */
  readonly ended?: () => string | undefined;
  /**
   * The room left in the shared memory budget, for an inlet whose outcome
   * says `room` (a sink's `put`, CS-1784). It is read before any argument
   * is, and the call copies at most the lesser of it and its annotation's
   * bound, so a copy that doesn't fit is refused before anything is
   * allocated. It is read again once the copy is made, before `body`
   * runs: a copy can run a source's code (a proxy's trap), which can put
   * something else meanwhile, so a call whose copy no longer fits is
   * refused then, with nothing applied. Either refusal is
   * `<inlet>: <parameter> doesn't fit the shared memory budget beside what
   * every source holds.`
   */
  readonly room?: () => number;
}

/**
 * `body` behind the boundary, by `spec`: each argument is copied in by its
 * parameter's schema (`copyIn`) before `body` runs, every parameter
 * against the one budget of `spec.outcome.bytes` (and of `options.room`,
 * when it has one: read before the copy and again after it), so `body`
 * sees copies only, and arguments past the parameters are never read.
 * `body` gets the copies, then the bytes the call was charged. A refusal
 * throws to the caller, or goes to `options.refused`; a call after its
 * container ends does what `spec.outcome.afterEnd` says (`options.ended`).
 */
export function inlet<A extends unknown[], R>(
  spec: InletSpec,
  body: (...args: A) => R,
  options: InletOptions<R> = {},
): (...args: unknown[]) => R {
  const { name, parameters, outcome } = spec;
  const { refused, ended, room } = options;
  if (room !== undefined && outcome.room !== true) {
    // Its refusals' text is closed (`messagesOf`): the room's comes from
    // its outcome.
    throw new Error(`${name}: a room needs an outcome that says room.`);
  }
  const wrapped = (...args: unknown[]): R => {
    const why = ended?.();
    if (why !== undefined) {
      if (outcome.afterEnd === "drop") {
        return undefined as R;
      }
      throw new Error(`${name}: ${why}.`);
    }
    const copies: unknown[] = [];
    const before = room === undefined ? undefined : roomOf(room);
    /** Bytes charged by the end of each parameter's copy. */
    const after: number[] = [];
    let spent = 0;
    try {
      for (let i = 0; i < parameters.length; i++) {
        const parameter = parameters[i]!;
        const value = args[i];
        if (value === undefined && parameter.optional) {
          copies.push(undefined);
          continue;
        }
        const copied = copyInCharged(
          parameter.schema,
          value,
          name,
          parameter.name,
          outcome.bytes - spent,
          before === undefined ? undefined : before - spent,
        );
        spent += copied.charged;
        after[i] = spent;
        copies.push(copied.value);
      }
      // A copy can run a source's code (a proxy's trap), which can put
      // something else meanwhile: what it copied must still fit, or it is
      // refused here, before `body` holds anything (CS-1784).
      const now = room === undefined ? Infinity : roomOf(room);
      if (spent > now) {
        // Named for the parameter whose copy took it past the room.
        const at = after.findIndex((bytes) => bytes > now);
        throw new BoundaryRefusal(name, parameters[at]!.name, "room");
      }
    } catch (error) {
      if (refused !== undefined && error instanceof BoundaryRefusal) {
        return refused(error);
      }
      throw error;
    }
    return body(...([...copies, spent] as unknown as A));
  };
  INLETS.set(wrapped, spec);
  return wrapped;
}

/** The room an `InletOptions.room` reports, never below 0: NaN is none left. */
function roomOf(room: () => number): number {
  const bytes = room();
  return bytes > 0 ? bytes : 0;
}

/** Whether `fn` is an inlet (`inlet` made it). */
export function isInlet(fn: unknown): boolean {
  return typeof fn === "function" && INLETS.has(fn);
}

/**
 * The spec `fn` was made from, if `inlet` made it: what a test checks a
 * member against once its container ends (test/capabilityWalk.test.ts).
 */
export function inletSpecOf(fn: unknown): InletSpec | undefined {
  return typeof fn === "function" ? INLETS.get(fn) : undefined;
}

/**
 * Every message an inlet named `name` over `parameters` can refuse with:
 * the closed set its text comes from.
 */
export function messagesOf({
  name,
  parameters,
  outcome,
}: InletSpec): Set<string> {
  const out = new Set<string>();
  const add = (path: string, ...rules: Rule[]) => {
    for (const rule of rules) {
      out.add(`${name}: ${path} ${RULES[rule]}.`);
    }
  };
  const seen = new Map<Schema, Set<string>>();
  const walk = (schema: Schema, path: string): void => {
    let paths = seen.get(schema);
    if (paths?.has(path)) {
      return;
    }
    if (!paths) {
      paths = new Set();
      seen.set(schema, paths);
    }
    paths.add(path);
    add(path, "type", "unreadable");
    switch (schema.type) {
      case "string":
        add(path, "value", "bound");
        return;
      case "number":
      case "bigint":
        add(path, "range");
        return;
      case "literal":
        add(path, "value");
        return;
      case "array":
        add(path, "bound", "hole", "accessor", "unknown");
        add(`${path}[*]`, "hole", "accessor", "unknown", "unreadable");
        walk(schema.of, `${path}[*]`);
        return;
      case "typedArray":
      case "arrayBuffer":
        add(path, "bound", "detached");
        return;
      case "record":
        add(path, "unknown", "bound");
        for (const [key, field] of Object.entries(schema.fields)) {
          add(`${path}.${key}`, "missing", "accessor", "unknown");
          walk(field.schema, `${path}.${key}`);
        }
        return;
      case "dictionary":
        add(path, "bound", "unknown");
        add(`${path}[*]`, "accessor", "unknown", "unreadable", "bound");
        walk(schema.of, `${path}[*]`);
        return;
      case "tagged":
        add(path, "unknown", "bound");
        add(`${path}.${schema.tag}`, "missing", "value", "accessor", "unknown");
        for (const record of Object.values(schema.cases)) {
          walk(record, path);
        }
        return;
      case "oneOf":
        for (const option of schema.of) {
          walk(option, path);
        }
        return;
      case "plain":
      case "structured":
        add(path, "depth", "bound", "hole", "accessor", "unknown", "detached");
        add(`${path}[*]`, "hole", "accessor", "unknown", "unreadable", "bound");
        return;
      default:
        return;
    }
  };
  for (const parameter of parameters) {
    walk(parameter.schema, parameter.name);
  }
  if (outcome.room === true) {
    for (const parameter of parameters) {
      add(parameter.name, "room");
    }
  }
  return out;
}
