// Values for the trust boundary's invariants (CS-1188,
// docs/design/trust-boundary.md), made from a schema by a seeded generator
// (mulberry32), so every run sees the same cases and a new inlet's schema is
// tried with no new test code. Nothing here imports the boundary's code: a
// schema is read as data, and the model of a value is this file's own. The
// model sink's `markDecoded` is imported only to make an asset its brand
// takes (CS-556).
import vm from "node:vm";
import type { Schema } from "../../../packages/core/src/boundary/schema.ts";
import { markDecoded } from "../../../packages/core/src/source/models.ts";
import {
  Credential,
  FetchProvider,
} from "../../../packages/core/src/io/fetchProvider.ts";

/**
 * Model assets this generator made for the model sink's brand (CS-556): kept
 * by reference, as an `AbortSignal` is, so neither wrapped nor modeled.
 */
const madeAssets = new WeakSet<object>();

/**
 * A benign value of brand `name`: a signal, a credential the engine's class
 * made and a URL (the resolver's inlet, CS-269), a fetch provider the
 * engine's class made (`ResolvedAsset.fetch`, CS-1564), or an asset the
 * engine's decoder would mark. All but the signal are kept by reference as
 * assets are (`madeAssets`).
 */
function brandValue(name: string): object {
  if (name === "AbortSignal") {
    return new AbortController().signal;
  }
  if (name === "Credential" || name === "URL") {
    const value =
      name === "Credential"
        ? new Credential({ headers: { Authorization: "Bearer brand" } })
        : new URL("https://brand.test/tileset.json");
    madeAssets.add(value);
    return value;
  }
  if (name === "FetchProvider") {
    const provider = new FetchProvider();
    madeAssets.add(provider);
    return provider;
  }
  const asset = {};
  markDecoded(asset);
  madeAssets.add(asset);
  return asset;
}

/** A seeded generator (mulberry32). */
export function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** `n` characters from a seeded generator. */
export const word = (r: () => number, n: number) =>
  Array.from(
    { length: n },
    () => ALPHABET[Math.floor(r() * ALPHABET.length)],
  ).join("");

export const pick = <T>(r: () => number, list: readonly T[]): T =>
  list[Math.floor(r() * list.length)]!;

/** What kind of node a generated value has at a place: what a form may replace. */
export type NodeKind =
  | "record"
  | "dictionary"
  | "array"
  | "typedArray"
  | "plainRecord"
  | "plainArray";

/** A place in a generated value: `holder[key]` holds a node of `kind`. */
export interface Node {
  readonly holder: Record<PropertyKey, unknown>;
  readonly key: PropertyKey;
  readonly kind: NodeKind;
  /** For a typed array, the element types its schema takes. */
  readonly types?: readonly string[];
  /** For a closed record, the fields its schema lists. */
  readonly fields?: readonly string[];
  /** For an array or a dictionary, what its entries are, and most entries. */
  readonly of?: Schema;
  readonly max?: number;
}

/** A generated value, in `box.value`, and its nodes. */
export interface Generated {
  readonly box: { value: unknown };
  readonly nodes: Node[];
}

const TYPED: Readonly<Record<string, new (n: number) => ArrayLike<unknown>>> = {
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
};

function typed(type: string, r: () => number, n: number): ArrayLike<unknown> {
  const array = new TYPED[type]!(n) as unknown as Record<number, unknown>;
  for (let i = 0; i < n; i++) {
    array[i] = type.startsWith("Big")
      ? BigInt(Math.floor(r() * 100))
      : Math.floor(r() * 100);
  }
  return array as unknown as ArrayLike<unknown>;
}

/**
 * A value `schema` accepts, made by `r`: small (arrays of 0 to 3 entries),
 * with every optional field present or absent by chance. `nodes` lists
 * every record, dictionary, array and typed array in it.
 */
export function generate(schema: Schema, r: () => number): Generated {
  const box: { value: unknown } = { value: undefined };
  const nodes: Node[] = [];
  const holder = box as unknown as Record<PropertyKey, unknown>;
  box.value = make(schema, r, nodes, holder, "value", 0);
  return { box, nodes };
}

function make(
  schema: Schema,
  r: () => number,
  nodes: Node[],
  holder: Record<PropertyKey, unknown>,
  key: PropertyKey,
  depth: number,
): unknown {
  switch (schema.type) {
    case "string":
      return schema.values
        ? pick(r, schema.values)
        : word(r, 1 + Math.floor(r() * Math.min(8, schema.max ?? 8)));
    case "number": {
      const min = schema.min ?? 0;
      const max = Math.min(schema.max ?? min + 10, min + 10);
      const n = min + r() * (max - min);
      return schema.integer ? Math.floor(n) : n;
    }
    case "boolean":
      return r() < 0.5;
    case "bigint":
      return BigInt(1 + Math.floor(r() * 1000));
    case "literal":
      return schema.value;
    case "undefined":
      return undefined;
    case "null":
      return null;
    case "function":
      return () => 0;
    case "brand":
      return brandValue(schema.name);
    case "array": {
      const out: unknown[] = [];
      nodes.push({
        holder,
        key,
        kind: "array",
        of: schema.of,
        max: schema.max,
      });
      const n = Math.min(schema.max, Math.floor(r() * 4));
      for (let i = 0; i < n; i++) {
        out.push(make(schema.of, r, nodes, out as never, i, depth + 1));
      }
      return out;
    }
    case "typedArray": {
      const type = pick(r, schema.types);
      nodes.push({ holder, key, kind: "typedArray", types: schema.types });
      return typed(type, r, Math.min(schema.max, Math.floor(r() * 6)));
    }
    case "arrayBuffer":
      return new ArrayBuffer(Math.min(schema.max, Math.floor(r() * 8)));
    case "record": {
      const out: Record<string, unknown> = {};
      nodes.push({
        holder,
        key,
        kind: "record",
        fields: Object.keys(schema.fields),
      });
      for (const [name, field] of Object.entries(schema.fields)) {
        if (!field.optional || r() < 0.5) {
          out[name] = make(field.schema, r, nodes, out, name, depth + 1);
        }
      }
      return out;
    }
    case "dictionary": {
      const out: Record<string, unknown> = {};
      nodes.push({
        holder,
        key,
        kind: "dictionary",
        of: schema.of,
        max: schema.max,
      });
      const n = Math.min(schema.max, Math.floor(r() * 4));
      for (let i = 0; i < n; i++) {
        const name = word(r, 6);
        out[name] = make(schema.of, r, nodes, out, name, depth + 1);
      }
      return out;
    }
    case "tagged": {
      const tag = pick(r, Object.keys(schema.cases));
      return make(schema.cases[tag]!, r, nodes, holder, key, depth);
    }
    case "oneOf":
      return make(pick(r, schema.of), r, nodes, holder, key, depth);
    case "plain":
    case "structured":
      return data(r, nodes, holder, key, depth, schema.type === "structured");
  }
}

/** What plain or structured data's entries are, nested. */
const dataSchema = (structured: boolean): Schema =>
  structured ? { type: "structured", depth: 1 } : { type: "plain", depth: 1 };

function data(
  r: () => number,
  nodes: Node[],
  holder: Record<PropertyKey, unknown>,
  key: PropertyKey,
  depth: number,
  structured: boolean,
): unknown {
  const roll = r();
  if (depth > 3 || roll < 0.4) {
    return pick(r, [word(r, 5), Math.floor(r() * 100), r() < 0.5, null]);
  }
  if (structured && roll < 0.5) {
    nodes.push({ holder, key, kind: "typedArray" });
    return typed(pick(r, Object.keys(TYPED)), r, Math.floor(r() * 5));
  }
  if (roll < 0.7) {
    const out: unknown[] = [];
    nodes.push({ holder, key, kind: "plainArray", of: dataSchema(structured) });
    for (let i = 0, n = Math.floor(r() * 3); i < n; i++) {
      out.push(data(r, nodes, out as never, i, depth + 1, structured));
    }
    return out;
  }
  const out: Record<string, unknown> = {};
  nodes.push({ holder, key, kind: "plainRecord", of: dataSchema(structured) });
  for (let i = 0, n = Math.floor(r() * 3); i < n; i++) {
    const name = word(r, 4);
    out[name] = data(r, nodes, out, name, depth + 1, structured);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Forms: hostile ones the boundary refuses, benign ones it copies as they are

/** What a form makes of a node, and what the boundary must do with it. */
export interface Form {
  readonly name: string;
  readonly expect: "refused" | "accepted";
  applies(node: Node): boolean;
  /** Replaces or changes the node in place. `canary` is text that must never reach a message. */
  apply(node: Node, r: () => number, canary: string): void;
}

const at = (node: Node) => node.holder[node.key];
const set = (node: Node, value: unknown) => {
  node.holder[node.key] = value;
};
const isRecordNode = (node: Node) =>
  node.kind === "record" ||
  node.kind === "dictionary" ||
  node.kind === "plainRecord";
const isArrayNode = (node: Node) =>
  node.kind === "array" || node.kind === "plainArray";
const isEntry = (node: Node) =>
  Array.isArray(node.holder) ||
  (typeof node.key === "string" && node.key !== "value");

/** Another realm's globals, for arrays and typed arrays made there. */
const REALM = vm.runInNewContext(
  "({ Array, Float64Array, Uint32Array, Object })",
) as {
  Array: ArrayConstructor;
  Object: ObjectConstructor;
};

/** A typed array of the same type and values, made in another realm. */
function inRealm(value: ArrayLike<unknown>): unknown {
  const type = Object.prototype.toString.call(value).slice(8, -1);
  const Other = vm.runInNewContext(type) as new (
    n: number,
  ) => Record<number, unknown>;
  const out = new Other(value.length);
  for (let i = 0; i < value.length; i++) {
    out[i] = value[i];
  }
  return out;
}

/** Calls a species subclass's own code made: it must stay 0. */
export const speciesCalls = { count: 0 };

/** A subclass of `value`'s type whose species and methods are user code that counts its calls. */
function speciesOf(value: ArrayLike<unknown>): unknown {
  const Base = TYPED[Object.prototype.toString.call(value).slice(8, -1)]!;
  const count = () => {
    speciesCalls.count++;
  };
  class Sneaky extends (Base as unknown as new (n: number) => object) {
    static get [Symbol.species]() {
      count();
      return Base;
    }
    slice() {
      count();
      return new Base(0);
    }
    set() {
      count();
    }
    get length() {
      count();
      return 0;
    }
  }
  const out = new Sneaky(value.length) as unknown as Record<number, unknown>;
  for (let i = 0; i < value.length; i++) {
    out[i] = value[i];
  }
  return out;
}

export const FORMS: readonly Form[] = [
  {
    name: "a getter in place of a field",
    expect: "refused",
    applies: (node) => isEntry(node),
    apply(node, _r, canary) {
      const value = at(node);
      Object.defineProperty(node.holder, node.key, {
        enumerable: true,
        configurable: true,
        get: () => {
          if (typeof value === "string") {
            throw new Error(canary);
          }
          return value;
        },
      });
    },
  },
  {
    name: "a setter-only field",
    expect: "refused",
    applies: (node) => isEntry(node),
    apply(node) {
      Object.defineProperty(node.holder, node.key, {
        enumerable: true,
        configurable: true,
        set: () => {},
      });
    },
  },
  {
    name: "a symbol key on a record",
    expect: "refused",
    applies: isRecordNode,
    apply(node, _r, canary) {
      (at(node) as Record<symbol, unknown>)[Symbol(canary)] = canary;
    },
  },
  {
    name: "a non-enumerable field on a record",
    expect: "refused",
    applies: isRecordNode,
    apply(node, _r, canary) {
      Object.defineProperty(at(node), canary, {
        value: canary,
        enumerable: false,
      });
    },
  },
  {
    name: "a field a closed record doesn't list",
    expect: "refused",
    applies: (node) => node.kind === "record",
    apply(node, _r, canary) {
      (at(node) as Record<string, unknown>)[canary] = canary;
    },
  },
  {
    name: "a symbol key or a hidden field on an array, never read",
    expect: "accepted",
    applies: isArrayNode,
    apply(node, _r, canary) {
      const array = at(node) as unknown as Record<PropertyKey, unknown>;
      array[Symbol(canary)] = canary;
      Object.defineProperty(array, canary, { value: canary });
    },
  },
  {
    name: "a sparse array of forged length",
    expect: "refused",
    applies: isArrayNode,
    apply(node) {
      (at(node) as unknown[]).length = 2 ** 30;
    },
  },
  {
    name: "a proxy whose length is forged",
    expect: "refused",
    applies: isArrayNode,
    apply(node, _r, canary) {
      const target = at(node) as unknown[];
      set(
        node,
        new Proxy(target, {
          getOwnPropertyDescriptor(t, key) {
            if (key === "length") {
              return {
                value: 2 ** 30,
                writable: true,
                enumerable: false,
                configurable: false,
              };
            }
            if (typeof key === "string" && /^\d+$/.test(key)) {
              return {
                value: canary,
                writable: true,
                enumerable: true,
                configurable: true,
              };
            }
            return Reflect.getOwnPropertyDescriptor(t, key);
          },
        }),
      );
    },
  },
  {
    name: "a proxy whose traps throw",
    expect: "refused",
    applies: (node) => isRecordNode(node) || isArrayNode(node),
    apply(node, _r, canary) {
      const thrower = () => {
        throw new Error(canary);
      };
      set(
        node,
        new Proxy(at(node) as object, {
          ownKeys: thrower,
          getOwnPropertyDescriptor: thrower,
          get: thrower,
        }),
      );
    },
  },
  {
    name: "a revoked proxy",
    expect: "refused",
    applies: (node) => isRecordNode(node) || isArrayNode(node),
    apply(node) {
      const { proxy, revoke } = Proxy.revocable(at(node) as object, {});
      revoke();
      set(node, proxy);
    },
  },
  {
    name: "a typed array forged from its prototype, with a huge length",
    expect: "refused",
    applies: (node) => node.kind === "typedArray",
    apply(node) {
      const type = Object.prototype.toString.call(at(node)).slice(8, -1);
      const forged = Object.create(TYPED[type]!.prototype) as object;
      Object.defineProperty(forged, "length", { value: 2 ** 30 });
      set(node, forged);
    },
  },
  {
    name: "a proxy of a typed array",
    expect: "refused",
    // Where a schema names a typed array: in plain or structured data a
    // proxy is a record of its indices, copied as one.
    applies: (node) => node.kind === "typedArray" && node.types !== undefined,
    apply(node) {
      set(node, new Proxy(at(node) as object, {}));
    },
  },
  {
    name: "a detached typed array",
    expect: "refused",
    applies: (node) => node.kind === "typedArray",
    apply(node) {
      const array = at(node) as ArrayLike<unknown> & { buffer: ArrayBuffer };
      structuredClone(array.buffer, { transfer: [array.buffer] });
    },
  },
  {
    name: "a typed array subclass whose species, slice, set and length are user code",
    expect: "accepted",
    applies: (node) => node.kind === "typedArray",
    apply(node) {
      set(node, speciesOf(at(node) as ArrayLike<unknown>));
    },
  },
  {
    name: "a typed array from another realm",
    expect: "accepted",
    applies: (node) => node.kind === "typedArray",
    apply(node) {
      set(node, inRealm(at(node) as ArrayLike<unknown>));
    },
  },
  {
    name: "an array from another realm",
    expect: "accepted",
    applies: isArrayNode,
    apply(node) {
      const out = new REALM.Array<unknown>();
      for (const entry of at(node) as unknown[]) {
        out.push(entry);
      }
      set(node, out);
    },
  },
  {
    name: "a record with a null prototype, or another realm's",
    expect: "accepted",
    applies: isRecordNode,
    apply(node, r) {
      const out =
        r() < 0.5
          ? Object.create(null)
          : (REALM.Object.create(REALM.Object.prototype) as object);
      Object.assign(out, at(node));
      set(node, out);
    },
  },
];

/** Exotic objects: each has an internal slot a record doesn't. */
const EXOTICS: readonly (() => object)[] = [
  () => new Date(0),
  () => new Map([["a", 1]]),
  () => new Set(["a"]),
  () => new WeakMap(),
  () => new DataView(new ArrayBuffer(8)),
  () => new SharedArrayBuffer(8),
  () => /a/,
  () => new Error("exotic"),
  () => Object(5) as object,
  () => Object("a") as object,
];

/** Forms added in CS-1188's fix round 1: exotic objects and a forged key list. */
export const MORE_FORMS: readonly Form[] = [
  {
    name: "an exotic object (a Date, a Map, a DataView, a shared buffer, an Error, a boxed primitive) in place of a record",
    expect: "refused",
    applies: (node) => isRecordNode(node) && isEntry(node),
    apply(node, r) {
      set(node, pick(r, EXOTICS)());
    },
  },
  {
    name: "a proxy whose ownKeys list is forged (an array-like of a million holes)",
    expect: "refused",
    // A million, not the 10⁸ of the review's probe: V8 allocates the list
    // before any check of the boundary's can run (about 1 GiB at 10⁸), a
    // cost no script can stop, since nothing tells a proxy apart.
    applies: isRecordNode,
    apply(node) {
      set(
        node,
        new Proxy(
          {},
          { ownKeys: () => ({ length: 1_000_000 }) as unknown as string[] },
        ),
      );
    },
  },
];

/** The element types and bound a container's entries may take as typed arrays, if any. */
function typedOf(
  schema: Schema | undefined,
): { types: readonly string[]; max: number } | undefined {
  if (schema === undefined) {
    return undefined;
  }
  switch (schema.type) {
    case "typedArray":
      return { types: schema.types, max: schema.max };
    case "oneOf":
      for (const option of schema.of) {
        const found = typedOf(option);
        if (found) {
          return found;
        }
      }
      return undefined;
    case "structured":
      return { types: ["Uint8Array", "Float64Array"], max: 2 ** 28 };
    default:
      return undefined;
  }
}

/** Bytes in one aliased buffer: small, so the form costs the test little, and many of them pass any budget. */
export const ALIAS_BYTES = 8 * 1024 * 1024;

/**
 * One buffer at many entries of a container, and many views over that one
 * buffer, entries alternating: their bytes together pass `budget` (an
 * inlet's per-call byte budget), while each passes every bound of its own.
 */
export function aliasing(budget: number): Form {
  /** The view type, its buffer's bytes and how many entries pass `budget`, for `node`. */
  const plan = (node: Node, r: () => number) => {
    const { types, max } = typedOf(node.of)!;
    const type = pick(r, types);
    const View = TYPED[type] as unknown as {
      new (buffer: ArrayBuffer): ArrayLike<unknown>;
      BYTES_PER_ELEMENT: number;
    };
    const bytes =
      Math.min(max, ALIAS_BYTES / View.BYTES_PER_ELEMENT) *
      View.BYTES_PER_ELEMENT;
    return { View, bytes, entries: Math.floor(budget / bytes) + 2 };
  };
  return {
    name: "one buffer at many entries, and many views over one buffer",
    expect: "refused",
    applies: (node) =>
      (node.kind === "array" ||
        node.kind === "dictionary" ||
        ((node.kind === "plainArray" || node.kind === "plainRecord") &&
          node.of?.type === "structured")) &&
      typedOf(node.of) !== undefined &&
      (node.max === undefined || node.max >= 4 * (budget / ALIAS_BYTES + 2)),
    apply(node, r) {
      const { View, bytes, entries } = plan(node, r);
      const buffer = new ArrayBuffer(bytes);
      const one = new View(buffer);
      // Their bytes together pass the budget; each passes its own bound.
      const list = Array.from({ length: entries }, (_, i) =>
        i % 2 === 0 ? one : new View(buffer),
      );
      set(
        node,
        node.kind === "array" || node.kind === "plainArray"
          ? list
          : Object.fromEntries(list.map((view, i) => [`a${i}`, view])),
      );
    },
  };
}

// ---------------------------------------------------------------------------
// The model: what an accepted value means, read by this file's own rules

const TAG = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  Symbol.toStringTag,
)!.get!;
const LENGTH = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  "length",
)!.get!;

/**
 * A value as plain, comparable data: typed arrays as their type and
 * values, records as their own enumerable string fields, sorted. Reads a
 * typed array by index (no user code runs), never by its methods.
 */
export function model(value: unknown): unknown {
  if (typeof value === "bigint") {
    return { bigint: String(value) };
  }
  if (typeof value === "function") {
    return "[function]";
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (value instanceof AbortSignal) {
    return "[signal]";
  }
  if (madeAssets.has(value)) {
    return "[asset]";
  }
  const type = Reflect.apply(TAG, value, []) as string | undefined;
  if (type !== undefined) {
    const n = Reflect.apply(LENGTH, value, []) as number;
    const values: unknown[] = [];
    for (let i = 0; i < n; i++) {
      values.push(model((value as Record<number, unknown>)[i]));
    }
    return { typed: type, values };
  }
  if (value instanceof ArrayBuffer) {
    return { buffer: [...new Uint8Array(value)] };
  }
  if (Array.isArray(value)) {
    return Array.from(value as unknown[], model);
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    if (descriptor.value !== undefined) {
      Object.defineProperty(out, key, {
        value: model(descriptor.value),
        enumerable: true,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// I1's proxies

/** Reads one proxy saw: by trap, then by key. */
export interface Reads {
  /** Trap and key (`ownKeys:*`) to count, for every proxy made. */
  readonly counts: Map<object, Map<string, number>>;
  /** Reads after `revoke`, by trap and key. */
  readonly late: string[];
  revoked: boolean;
}

export function reads(): Reads {
  return { counts: new Map(), late: [], revoked: false };
}

/**
 * `value` with every record and array in it, at any depth, wrapped in a
 * proxy whose traps count each read and, once `log.revoked`, record a late
 * read and throw. Typed arrays, buffers, functions and signals aren't
 * wrapped: a proxy of one is refused, which is another test's case.
 * Returns the wrapped value and every target, for the test to scramble.
 */
export function wrap(
  value: unknown,
  log: Reads,
): { wrapped: unknown; targets: object[] } {
  const targets: object[] = [];
  const go = (v: unknown): unknown => {
    if (ArrayBuffer.isView(v)) {
      targets.push(v); // scrambled too: a copy must not share its buffer
      return v;
    }
    if (
      typeof v !== "object" ||
      v === null ||
      v instanceof ArrayBuffer ||
      v instanceof AbortSignal ||
      madeAssets.has(v)
    ) {
      return v;
    }
    // A target of wrapped children, each field's descriptor kept.
    const target = (
      Array.isArray(v) ? [] : Object.create(Object.getPrototypeOf(v) as object)
    ) as object;
    for (const key of Reflect.ownKeys(v)) {
      const d = Object.getOwnPropertyDescriptor(v, key)!;
      if ("value" in d && key !== "length") {
        d.value = go(d.value);
      }
      Object.defineProperty(target, key, d);
    }
    targets.push(target);
    const counts = new Map<string, number>();
    const count = (trap: string, key: PropertyKey | undefined) => {
      const name = `${trap}:${key === undefined ? "*" : String(key)}`;
      if (log.revoked) {
        log.late.push(name);
        throw new TypeError("a late read");
      }
      counts.set(name, (counts.get(name) ?? 0) + 1);
    };
    const proxy = new Proxy(target, {
      ownKeys(t) {
        count("ownKeys", undefined);
        return Reflect.ownKeys(t);
      },
      getOwnPropertyDescriptor(t, k) {
        count("getOwnPropertyDescriptor", k);
        return Reflect.getOwnPropertyDescriptor(t, k);
      },
      get(t, k, receiver) {
        count("get", k);
        return Reflect.get(t, k, receiver) as unknown;
      },
      has(t, k) {
        count("has", k);
        return Reflect.has(t, k);
      },
      getPrototypeOf(t) {
        count("getPrototypeOf", undefined);
        return Reflect.getPrototypeOf(t);
      },
    });
    log.counts.set(proxy, counts);
    return proxy;
  };
  return { wrapped: go(value), targets };
}

/** Every read a proxy saw more than once, and every `[[Get]]`: what reading once forbids. */
export function rereads(log: Reads): string[] {
  const out: string[] = [];
  for (const counts of log.counts.values()) {
    for (const [name, n] of counts) {
      if (n > 1 || name.startsWith("get:")) {
        out.push(`${name} × ${n}`);
      }
    }
  }
  return out;
}

/** Changes every target after the call: what the engine holds must not change. */
export function scramble(targets: readonly object[]): void {
  for (const target of targets) {
    if (ArrayBuffer.isView(target)) {
      const bytes = new Uint8Array(
        target.buffer,
        target.byteOffset,
        target.byteLength,
      );
      bytes.fill(0x5a);
      continue;
    }
    if (Array.isArray(target)) {
      target.push("scrambled");
      for (let i = 0; i < target.length; i++) {
        target[i] = "scrambled";
      }
      continue;
    }
    for (const key of Reflect.ownKeys(target)) {
      const d = Object.getOwnPropertyDescriptor(target, key)!;
      if ("value" in d && d.writable) {
        (target as Record<PropertyKey, unknown>)[key] = "scrambled";
      }
    }
    (target as Record<string, unknown>).scrambled = "scrambled";
  }
}

/** A canary: random text that must never appear in the engine's text, not even an eight-character piece of it. */
export function canary(r: () => number): string {
  return `Cn${word(r, 22)}`;
}

/** The canaries any eight-character piece of which `text` holds. */
export function leaked(text: string, canaries: Iterable<string>): string[] {
  const out: string[] = [];
  for (const c of canaries) {
    for (let i = 0; i + 8 <= c.length; i++) {
      if (text.includes(c.slice(i, i + 8))) {
        out.push(c);
        break;
      }
    }
  }
  return out;
}
