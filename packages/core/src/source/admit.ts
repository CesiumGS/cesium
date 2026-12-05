/**
 * One way in for a source's push (CS-847, CS-1102 A): `admit` checks a
 * push once, at `SourceHost.changed`, and has three outcomes.
 *
 * - **A checked change** (`CheckedChange`): a value of a type only this
 *   module makes, built from what it checked, so a source changing its own
 *   object afterward changes nothing queued. The queue holds these alone,
 *   and the apply phase takes nothing else.
 * - **An invalidation of everything,** with why, for a known kind that is
 *   malformed in any way: a field of the wrong type, a field it doesn't
 *   know, arrays that don't agree in length. Its source loads committed
 *   state again, so nothing is lost but samples, which a reload doesn't
 *   bring back.
 * - **Nothing,** for a kind it doesn't know: the union is open (CS-831's
 *   S5), so later kinds don't break sources.
 *
 * A push is read through the trust boundary (CS-1188, `../boundary/`,
 * its schema `PUSH` in `inlets.ts`): once, into a copy the engine owns,
 * each length bounded before anything is read by it, with fixed text for
 * a refusal. A getter, a symbol or a non-enumerable field is refused, never
 * read. What the schema can't say (lengths that agree, numbers that are
 * finite, a change set's rules) is checked here, on the copy.
 */
import { BoundaryRefusal, copyIn } from "../boundary/copyIn.ts";
import { UNKNOWN } from "../boundary/schema.ts";
import { checkChangeSet, type ChangeSet } from "./editing.ts";
import { INLETS, MAX_VERSION_LENGTH } from "./inlets.ts";
import type {
  ContentKey,
  InvalidateChange,
  SampleBatch,
  SourceExtent,
} from "./types.ts";

/** Held by this module alone: only it makes a checked change. */
const TOKEN = Symbol("CheckedChange");

/** A checked change's maker is this module's alone. */
abstract class Checked {
  constructor(token: symbol) {
    if (token !== TOKEN) {
      throw new TypeError("a checked change: only admit makes one.");
    }
  }
}

/** An invalidation `admit` checked: keys of strings, an extent of numbers, a version. */
export class CheckedInvalidation extends Checked implements InvalidateChange {
  readonly kind = "invalidate";
  readonly keys?: readonly ContentKey[];
  readonly region?: SourceExtent;
  readonly version?: string;

  constructor(
    token: symbol,
    keys: readonly ContentKey[] | undefined,
    region?: SourceExtent,
    version?: string,
  ) {
    super(token);
    if (keys !== undefined) {
      this.keys = keys;
    }
    if (region !== undefined) {
      this.region = region;
    }
    if (version !== undefined) {
      this.version = version;
    }
  }

  /** Whether it invalidates everything: neither keys nor a region. */
  get everything(): boolean {
    return this.keys === undefined && this.region === undefined;
  }
}

/** A change set `admit` checked (`checkChangeSet`): resolved against its content when it applies. */
export class CheckedFeatures extends Checked {
  readonly kind = "features";
  constructor(
    token: symbol,
    readonly changes: ChangeSet,
  ) {
    super(token);
  }
}

/** Samples `admit` checked: a time and a name for each, positions and values that agree. */
export class CheckedSamples extends Checked {
  readonly kind = "samples";
  constructor(
    token: symbol,
    readonly samples: SampleBatch,
  ) {
    super(token);
  }
}

/** What the queue and the apply phase take. */
export type CheckedChange =
  CheckedInvalidation | CheckedFeatures | CheckedSamples;

/** A push, admitted. */
export interface Admitted {
  readonly change: CheckedChange;
  /** Its ops, as the queue's bound counts them: a change set's, an invalidation's keys, else one. */
  readonly ops: number;
  /** Why a known kind was refused, in the engine's own words: `change` is then an invalidation of everything. */
  readonly refused?: Error;
  /** What the refused push was. */
  readonly what?: "invalidation" | "change set" | "push of samples" | "push";
}

export { MAX_VERSION_LENGTH };

/** A push as the boundary copied it (`PUSH`). */
type Copied =
  | {
      readonly kind: "invalidate";
      readonly keys?: readonly ContentKey[];
      readonly region?: SourceExtent;
      readonly version?: string;
    }
  | { readonly kind: "features"; readonly changes: ChangeSet }
  | { readonly kind: "samples"; readonly samples: SampleBatch };

/**
 * `change` checked, an invalidation of everything for a malformed known
 * kind (anything that isn't a push of a known kind's shape), or undefined
 * for a kind it doesn't know.
 */
export function admit(change: unknown): Admitted | undefined {
  const { name, parameters, outcome } = INLETS.changed;
  let copied: Copied | typeof UNKNOWN;
  try {
    copied = copyIn(
      parameters[0].schema,
      change,
      name,
      parameters[0].name,
      outcome.bytes,
    );
  } catch (error) {
    if (error instanceof BoundaryRefusal) {
      return admitRefused(error);
    }
    throw error;
  }
  return admitCopy(copied);
}

/** A push the boundary copied (`INLETS.changed`), checked: what `SourceHost.changed`'s inlet takes. */
export function admitCopy(
  copied: Copied | typeof UNKNOWN,
): Admitted | undefined {
  if (copied === UNKNOWN) {
    return undefined; // a kind it doesn't know: the union is open (CS-831's S5)
  }
  try {
    const checked =
      copied.kind === "invalidate"
        ? checkInvalidation(copied)
        : copied.kind === "features"
          ? checkFeatures(copied.changes)
          : checkSamples(copied.samples);
    return { change: checked, ops: opsOf(checked) };
  } catch (error) {
    return refusal(
      error,
      copied.kind === "invalidate"
        ? "invalidation"
        : copied.kind === "features"
          ? "change set"
          : "push of samples",
    );
  }
}

/** A push the boundary refused: an invalidation of everything, with why. */
export function admitRefused(error: BoundaryRefusal): Admitted {
  const path = error.path;
  return refusal(
    error,
    path.startsWith("change.changes")
      ? "change set"
      : path.startsWith("change.samples")
        ? "push of samples"
        : /^change\.(?:keys|region|version)/.test(path)
          ? "invalidation"
          : "push",
  );
}

/** A malformed push: an invalidation of everything, with why. */
function refusal(
  error: unknown,
  what: NonNullable<Admitted["what"]>,
): Admitted {
  return {
    change: invalidation(),
    ops: 1,
    // Engine-made either way: the boundary's text, or a check's own.
    refused: error instanceof Error ? error : new TypeError("malformed."),
    what,
  };
}

/** An invalidation the engine makes itself: of `keys`, else of everything. */
export function invalidation(
  keys?: readonly ContentKey[],
): CheckedInvalidation {
  return new CheckedInvalidation(
    TOKEN,
    keys === undefined ? undefined : [...keys],
  );
}

function checkInvalidation(
  change: Extract<Copied, { kind: "invalidate" }>,
): CheckedInvalidation {
  const box = change.region?.box;
  if (box && (box.min.length !== 3 || box.max.length !== 3)) {
    throw new TypeError(
      "an invalidation's region's box corners are three finite numbers.",
    );
  }
  return new CheckedInvalidation(
    TOKEN,
    change.keys,
    change.region,
    change.version,
  );
}

function checkFeatures(changes: ChangeSet): CheckedFeatures {
  checkChangeSet(changes);
  return new CheckedFeatures(TOKEN, changes);
}

function checkSamples(samples: SampleBatch): CheckedSamples {
  const count = samples.times.length;
  if (samples.names.length !== count) {
    throw new TypeError("samples: its names are strings, one per time.");
  }
  if (
    samples.positions !== undefined &&
    (samples.positions.length !== count * 3 ||
      !samples.positions.every(Number.isFinite))
  ) {
    throw new TypeError(
      "samples: its positions are a Float64Array of finite numbers, three per time.",
    );
  }
  for (const column of Object.values(samples.values ?? {})) {
    if (column.length !== count || !column.every(Number.isFinite)) {
      throw new TypeError(
        "samples: its values are Float64Arrays of finite numbers, one per time.",
      );
    }
  }
  return new CheckedSamples(TOKEN, samples);
}

/** Its ops against the queue's bound (`MAX_QUEUED_CHANGES`), read from the checked value. */
function opsOf(change: CheckedChange): number {
  return change.kind === "features"
    ? Math.max(1, change.changes.ops.length)
    : change.kind === "invalidate"
      ? Math.max(1, change.keys?.length ?? 1)
      : 1;
}
