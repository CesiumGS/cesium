/**
 * The trust boundary's schema language (CS-1188, docs/design/trust-boundary.md):
 * plain data that says what an inlet takes, so a seam's table can be read,
 * tested and listed. Nothing here names a seam; each seam brings its own
 * table, and `copyIn` reads a value by it.
 */
import { isCredential } from "../io/fetchProvider.ts";

/** The element types a typed array may have. */
export type TypedArrayType =
  | "Int8Array"
  | "Uint8Array"
  | "Uint8ClampedArray"
  | "Int16Array"
  | "Uint16Array"
  | "Int32Array"
  | "Uint32Array"
  | "Float32Array"
  | "Float64Array"
  | "BigInt64Array"
  | "BigUint64Array";

/** A record's field: its schema, and whether it may be absent (or `undefined`). */
export interface Field {
  readonly schema: Schema;
  readonly optional?: true;
}

/** What an inlet takes, as data. `docs/design/trust-boundary.md` has the table. */
export type Schema =
  | {
      readonly type: "string";
      readonly nonEmpty?: true;
      readonly max?: number;
      readonly values?: readonly string[];
    }
  | {
      readonly type: "number";
      readonly finite?: true;
      readonly integer?: true;
      readonly min?: number;
      readonly max?: number;
    }
  | { readonly type: "boolean" }
  | { readonly type: "bigint"; readonly min?: bigint; readonly max?: bigint }
  | { readonly type: "literal"; readonly value: string | number | boolean }
  | { readonly type: "undefined" }
  | { readonly type: "null" }
  | { readonly type: "function" }
  | {
      readonly type: "brand";
      /** What the brand is, for the schema's reader: "AbortSignal". */
      readonly name: string;
      /** Whether `value` carries the brand: an intrinsic check that runs no code of the value's. */
      readonly check: (value: object) => boolean;
    }
  | { readonly type: "array"; readonly of: Schema; readonly max: number }
  | {
      readonly type: "typedArray";
      readonly types: readonly TypedArrayType[];
      readonly max: number;
    }
  | { readonly type: "arrayBuffer"; readonly max: number }
  | {
      readonly type: "record";
      readonly fields: Readonly<Record<string, Field>>;
    }
  | { readonly type: "dictionary"; readonly of: Schema; readonly max: number }
  | {
      readonly type: "tagged";
      /** The field that picks the case: a string. */
      readonly tag: string;
      /** Each case's record, its tag field included. */
      readonly cases: Readonly<Record<string, RecordSchema>>;
      /** A value without a tag it knows (not a record, no tag, a tag no case has) gives `UNKNOWN` rather than a refusal. */
      readonly open?: true;
    }
  | { readonly type: "oneOf"; readonly of: readonly Schema[] }
  | { readonly type: "plain"; readonly depth: number }
  | { readonly type: "structured"; readonly depth: number };

/** A record's schema. */
export type RecordSchema = Extract<Schema, { type: "record" }>;

/** What an open `tagged` schema gives for a tag no case has. */
export const UNKNOWN: unique symbol = Symbol("unknown");

/** One parameter of an inlet: its name (the root of every path) and its schema. */
export interface Parameter {
  readonly name: string;
  readonly schema: Schema;
  /** It may be left out (or `undefined`). */
  readonly optional?: true;
  /**
   * Most bytes of typed arrays and `ArrayBuffer`s one call copies from it,
   * all of them together, aliases charged each time (default none).
   */
  readonly bytes?: number;
}

// ---------------------------------------------------------------------------
// Constructors, so a table reads as a table

/** Schemas by kind. */
export const s = {
  string(
    options: {
      nonEmpty?: true;
      max?: number;
      values?: readonly string[];
    } = {},
  ): Schema {
    return { type: "string", ...options };
  },
  number(
    options: { finite?: true; integer?: true; min?: number; max?: number } = {},
  ): Schema {
    return { type: "number", ...options };
  },
  boolean(): Schema {
    return { type: "boolean" };
  },
  bigint(options: { min?: bigint; max?: bigint } = {}): Schema {
    return { type: "bigint", ...options };
  },
  literal(value: string | number | boolean): Schema {
    return { type: "literal", value };
  },
  undefined(): Schema {
    return { type: "undefined" };
  },
  null(): Schema {
    return { type: "null" };
  },
  function(): Schema {
    return { type: "function" };
  },
  brand(name: string, check: (value: object) => boolean): Schema {
    return { type: "brand", name, check };
  },
  array(of: Schema, max: number): Schema {
    return { type: "array", of, max };
  },
  typedArray(types: readonly TypedArrayType[], max: number): Schema {
    return { type: "typedArray", types, max };
  },
  arrayBuffer(max: number): Schema {
    return { type: "arrayBuffer", max };
  },
  record(
    required: Readonly<Record<string, Schema>>,
    optional: Readonly<Record<string, Schema>> = {},
  ): RecordSchema {
    const fields: Record<string, Field> = {};
    for (const [name, schema] of Object.entries(required)) {
      fields[name] = { schema };
    }
    for (const [name, schema] of Object.entries(optional)) {
      fields[name] = { schema, optional: true };
    }
    return { type: "record", fields };
  },
  dictionary(of: Schema, max: number): Schema {
    return { type: "dictionary", of, max };
  },
  tagged(
    tag: string,
    cases: Readonly<Record<string, RecordSchema>>,
    options: { open?: true } = {},
  ): Schema {
    return { type: "tagged", tag, cases, ...options };
  },
  oneOf(...of: Schema[]): Schema {
    return { type: "oneOf", of };
  },
  plain(depth: number): Schema {
    return { type: "plain", depth };
  },
  structured(depth: number): Schema {
    return { type: "structured", depth };
  },
} as const;

const ABORT_ABORTED = Object.getOwnPropertyDescriptor(
  globalThis.AbortSignal?.prototype ?? {},
  "aborted",
)?.get;

/**
 * An `AbortSignal`, by its intrinsic `aborted` getter: a proxy or a
 * look-alike fails it. A stated exception to reading once, as a function
 * is: the signal is kept by reference, and the engine reads it later (its
 * `aborted`, its events), as the platform object it is.
 */
export const ABORT_SIGNAL: Schema = s.brand("AbortSignal", (value) => {
  if (ABORT_ABORTED === undefined) {
    return false;
  }
  try {
    Reflect.apply(ABORT_ABORTED, value, []);
    return true;
  } catch {
    return false;
  }
});

const URL_HREF = Object.getOwnPropertyDescriptor(
  globalThis.URL?.prototype ?? {},
  "href",
)?.get;

/**
 * A `URL`, by its intrinsic `href` getter: a look-alike fails it. Kept by
 * reference by `copyIn`; an inlet that takes one copies it
 * (`new URL(value.href)`) before it reads anything else of it.
 */
export const URL_OBJECT: Schema = s.brand("URL", (value) => {
  if (URL_HREF === undefined) {
    return false;
  }
  try {
    return typeof Reflect.apply(URL_HREF, value, []) === "string";
  } catch {
    return false;
  }
});

/**
 * A `Credential` the engine's own class made (CS-269 round 2,
 * docs/design/content-profiles.md): membership in the module-private set
 * its constructor fills, never `instanceof`, so a forged prototype, a
 * record with a `headers` field or a subclass's instance fails it. The
 * third stated exception to reading once, with `ABORT_SIGNAL` and a
 * function: a credential stays live (a 401's renewal and `rotate` change
 * it in place), so it is kept by reference.
 */
export const CREDENTIAL: Schema = s.brand("Credential", (value) =>
  isCredential(value),
);
