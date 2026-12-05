/**
 * The trust boundary's schema language (CS-1188, docs/design/trust-boundary.md):
 * plain data that says what an inlet takes, so a seam's table can be read,
 * tested and listed. Nothing here names a seam; each seam brings its own
 * table, and `copyIn` reads a value by it.
 */
import { isCredential, isFetchProvider } from "../io/fetchProvider.ts";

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

/**
 * What an inlet does with what it is handed (CS-1049's rule 9,
 * docs/design/lifetime-and-boundary.md): an annotation on a schema node, as
 * data. An inlet's root carries one, and so does each case of each tagged
 * schema, however nested; any other node may. A node with none of its own
 * takes its nearest annotated ancestor's (`outcomesOf`). The table in
 * docs/design/trust-boundary.md is generated from them (`inletTable`).
 */
export interface Outcome {
  /**
   * Most bytes one call copies in through this node, every value under it
   * together: typed arrays and `ArrayBuffer`s their bytes, strings 2 bytes
   * per UTF-16 code unit, charged at copy-in, aliases each time. On an
   * inlet's root it is the call's budget; on a node under it, that node's
   * share of it. Numbers, booleans and entries are bounded by counts, as
   * CPU bounds, not bytes.
   */
  readonly bytes: number;
  /**
   * What a refusal does: `throw` to the caller; `invalidate`, an
   * invalidation of everything, reported, so its source loads committed
   * state again; or `drop`, reported, nothing applied.
   */
  readonly refusal: "throw" | "invalidate" | "drop";
  /**
   * What a call after its container ends does: `throw`, or `drop` without a
   * word; `never` for a value the engine reads while its container lives
   * and asks for no more after it.
   */
  readonly afterEnd: "throw" | "drop" | "never";
  /**
   * Its apply rule, in words: what applies and from when. A pushed value
   * keeps the two-outcome rule: it applies to what is resident, or is
   * dropped or invalidated so the source's reload brings it.
   */
  readonly apply: string;
  /**
   * On an inlet's root: what it copies is held, charged to the shared
   * memory budget (a sink's `put`, CS-1784), so its copy must also fit the
   * room left there, beside what every source holds. One that doesn't is
   * refused, `<inlet>: <parameter> doesn't fit the shared memory budget
   * beside what every source holds.`
   */
  readonly room?: true;
}

/** What an inlet takes, as data. `docs/design/trust-boundary.md` has the table. */
export type Schema = SchemaKind & {
  /** Its outcome: required on an inlet's root and on each tagged case. */
  readonly outcome?: Outcome;
};

/** The kinds of schema, without their annotation. */
type SchemaKind =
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
}

/**
 * An inlet: its name (what its messages start with), its parameters, and
 * its root's outcome, whose `bytes` is the budget of one call, every
 * parameter together. Each function `inlet` (`copyIn.ts`) makes is built
 * from one, and the table in docs/design/trust-boundary.md lists them.
 */
export interface InletSpec {
  readonly name: string;
  readonly parameters: readonly Parameter[];
  readonly outcome: Outcome;
}

/** A node's own outcome or its nearest annotated ancestor's, where it is required. */
export interface PlacedOutcome {
  /** The node's path, as messages give it (`change.changes.ops[*]`). */
  readonly path: string;
  /** The tagged case it is, `tag: value`, or undefined for the root. */
  readonly case: string | undefined;
  /** Its outcome, its own or inherited. */
  readonly outcome: Outcome;
  /** Whether the node carries it itself, not by inheritance. */
  readonly own: boolean;
}

/** `schema` with `outcome` as its annotation: a new node, frozen. */
export function annotate<S extends Schema>(schema: S, outcome: Outcome): S {
  return Object.freeze({
    ...schema,
    outcome: Object.freeze({ ...outcome }),
  }) as S;
}

/**
 * The outcome at every node of `spec` that requires one: its root (its
 * own), and each case of each tagged schema, at any depth (its own, or its
 * nearest annotated ancestor's). In the order a reader meets them.
 */
export function outcomesOf(spec: InletSpec): PlacedOutcome[] {
  const out: PlacedOutcome[] = [];
  const root = spec.parameters.map((p) => p.name).join(", ");
  out.push({ path: root, case: undefined, outcome: spec.outcome, own: true });
  const seen = new Set<Schema>();
  const walk = (schema: Schema, path: string, inherited: Outcome): void => {
    if (seen.has(schema)) {
      return; // a shared node: met once, where the reader first sees it
    }
    seen.add(schema);
    const here = schema.outcome ?? inherited;
    switch (schema.type) {
      case "array":
      case "dictionary":
        walk(schema.of, `${path}[*]`, here);
        return;
      case "record":
        for (const [key, field] of Object.entries(schema.fields)) {
          walk(field.schema, `${path}.${key}`, here);
        }
        return;
      case "oneOf":
        for (const option of schema.of) {
          walk(option, path, here);
        }
        return;
      case "tagged":
        for (const [value, record] of Object.entries(schema.cases)) {
          out.push({
            path,
            case: `${schema.tag}: ${value}`,
            outcome: record.outcome ?? here,
            own: record.outcome !== undefined,
          });
          // Its fields: the case's own outcome is theirs.
          const fields = record.fields;
          for (const [key, field] of Object.entries(fields)) {
            walk(field.schema, `${path}.${key}`, record.outcome ?? here);
          }
        }
        return;
      default:
        return;
    }
  };
  for (const parameter of spec.parameters) {
    walk(parameter.schema, parameter.name, spec.outcome);
  }
  return out;
}

/** What an annotation lacks, by field name: empty for a complete one. */
export function incomplete(outcome: Partial<Outcome> | undefined): string[] {
  const lacks: string[] = [];
  if (
    outcome?.bytes === undefined ||
    !Number.isSafeInteger(outcome.bytes) ||
    outcome.bytes < 0
  ) {
    lacks.push("bytes");
  }
  if (!["throw", "invalidate", "drop"].includes(outcome?.refusal as string)) {
    lacks.push("refusal");
  }
  if (!["throw", "drop", "never"].includes(outcome?.afterEnd as string)) {
    lacks.push("afterEnd");
  }
  if (typeof outcome?.apply !== "string" || outcome.apply.length === 0) {
    lacks.push("apply");
  }
  return lacks;
}

/** A byte count as a reader takes it in: `256 MiB`, `64 KiB`, `4224 bytes`. */
export function bytesText(bytes: number): string {
  for (const [unit, size] of [
    ["GiB", 1024 ** 3],
    ["MiB", 1024 ** 2],
    ["KiB", 1024],
  ] as const) {
    if (bytes >= size && bytes % size === 0) {
      return `${bytes / size} ${unit}`;
    }
  }
  return `${bytes} bytes`;
}

/** Each seam's inlets, for the generated table. */
export interface SeamInlets {
  /** The seam, as the table's heading names it. */
  readonly seam: string;
  /** Where its schemas live, a path from the repository's root. */
  readonly file: string;
  readonly inlets: readonly InletSpec[];
}

/**
 * The inlet table, as Markdown: one row per required outcome of every
 * inlet of every seam, each with its bytes, refusal, after-end and apply
 * rule. docs/design/trust-boundary.md holds it between its markers
 * (`INLET_TABLE_START`, `INLET_TABLE_END`), and test/inletTable.test.ts
 * fails when it's stale.
 */
export function inletTable(seams: readonly SeamInlets[]): string {
  const cell = (text: string) => text.replaceAll("|", "\\|");
  const lines: string[] = [];
  for (const { seam, file, inlets } of seams) {
    if (lines.length > 0) {
      lines.push("");
    }
    lines.push(`**${seam}** (\`${file}\`):`, "");
    lines.push(
      "| Inlet | Node | Bytes | On refusal | After its container ends | Applies |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    for (const spec of inlets) {
      for (const placed of outcomesOf(spec)) {
        const { outcome } = placed;
        const node =
          placed.case === undefined
            ? `\`${placed.path}\``
            : `\`${placed.path}\`, \`${placed.case}\``;
        const inherited = placed.own ? "" : " (inherited)";
        lines.push(
          `| \`${spec.name}\` | ${node}${inherited} | ${bytesText(outcome.bytes)} | ${outcome.refusal} | ${outcome.afterEnd} | ${cell(outcome.apply)} |`,
        );
      }
    }
  }
  return lines.join("\n");
}

/** The markers around the generated table in docs/design/trust-boundary.md. */
export const INLET_TABLE_START =
  "<!-- inlet table: generated from the annotations (test/inletTable.test.ts); edit the schemas, not this -->";
export const INLET_TABLE_END = "<!-- end of the inlet table -->";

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

/**
 * A `FetchProvider` its own constructor made (`ResolvedAsset.fetch`,
 * CS-1545 A): membership in the module-private map the constructor fills,
 * never `instanceof`. Kept by reference, like a credential, since a provider
 * is live (its hooks, its rules and its transport answer each request).
 * Unlike a credential's brand, it accepts a subclass's instance (the base
 * constructor made it too) and the instance isn't frozen: a provider is
 * behavior, and its transport sees every request of its content, credentials
 * included, so it is trusted as its resolver is. A forged prototype, a
 * record with a `fetch` method and a proxy of a real provider fail it
 * (docs/design/trust-boundary.md, "Reading a value once").
 */
export const FETCH_PROVIDER: Schema = s.brand("FetchProvider", (value) =>
  isFetchProvider(value),
);
