// One copy of the engine per page (CS-1444). An application can load two
// copies: it imports an @cesium/* package next to cesium, for example. The
// two copies' objects don't mix (a world, a `Credential` or a source of one
// is unknown to the other), and the failure is quiet: a token from a
// `Credential` of one copy, given to the other's sources, never renews.
//
// So each copy claims a slot on the global object the first time it makes
// an engine or a `Credential`, and a copy that finds another copy's claim
// there warns once, naming both builds and the fix. Nothing runs when the
// module is evaluated. The warning
// goes to the console, not to `Engine.errors`: a `Credential` has no engine,
// and the page needs to hear before any engine exists. The check is advisory:
// where the global object is frozen (a SES compartment), it is skipped.

/** The slot, a registered symbol so every copy finds the same one. Format 2. */
const SLOT = Symbol.for("cesium.engineCopy.v2");

/**
 * The package and version of this build, put in by the package build
 * (`define`). Source builds and tests don't have it.
 */
declare const __CESIUM_BUILD__: string | undefined;

/** What a copy writes in the slot (format 2). */
export interface EngineCopy {
  readonly format: 2;
  /** The package and version this copy was built as. */
  readonly build: string;
  /** Random, made when the copy's module was evaluated: tells copies apart. */
  readonly token: string;
}

function randomToken(): string {
  const bytes = new Uint8Array(8);
  try {
    globalThis.crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A copy's record; tests make the records another copy would have written. */
export function engineCopy(
  build: string = typeof __CESIUM_BUILD__ === "string"
    ? __CESIUM_BUILD__
    : "an unknown build",
  token: string = randomToken(),
): EngineCopy {
  return Object.freeze({ format: 2, build, token });
}

let thisCopy: EngineCopy | undefined;
/** The tokens of the other copies warned of: each once. */
const warnedOf = new Set<string>();

/**
 * The warning a copy gives when another copy has claimed the page: both
 * copies' builds and the fix.
 */
export function twoCopiesMessage(first: string, second: string): string {
  return (
    `Two copies of the engine are loaded on this page: one is ${first} and one is ${second}. ` +
    "Their objects don't mix: a world, a source or a Credential made by one is unknown to the other, so a Credential from one copy, given to the other's sources, never renews. " +
    "An application can load two copies when it imports an @cesium/* package next to cesium, for example. " +
    "Import cesium's own entry points (cesium/time, cesium/ui and the others) instead, so the page loads one copy."
  );
}

/** A record field that is a non-empty string, or `fallback`. */
function field(
  record: object,
  name: "build" | "token",
  fallback: string,
): string {
  const value = (record as Record<string, unknown>)[name];
  return typeof value === "string" && value !== "" ? value : fallback;
}

/**
 * Claims the page for this copy of the engine (`Engine.create` and the
 * `Credential` constructor call it). The first copy to call it takes the
 * slot; when another copy already holds it, this copy warns once, in the
 * console, naming both. `copy` and `scope` stand in for this copy and the
 * page in tests. It never throws: a frozen global skips the check.
 */
export function claimEngineCopy(
  copy: EngineCopy = (thisCopy ??= engineCopy()),
  scope: object = globalThis,
): void {
  try {
    const held = (scope as Record<symbol, unknown>)[SLOT];
    if (held === copy) {
      return;
    }
    if (held === undefined) {
      Object.defineProperty(scope, SLOT, {
        value: copy,
        writable: true,
        enumerable: false,
        configurable: true,
      });
      return;
    }
    if (typeof held !== "object" || held === null) {
      return;
    }
    const heldToken = field(held, "token", "");
    const token = field(copy, "token", "");
    // The same copy again (a record made twice from it): no warning.
    if (heldToken !== "" && heldToken === token) {
      return;
    }
    const key = heldToken === "" ? "unknown" : heldToken;
    if (warnedOf.has(key)) {
      return;
    }
    warnedOf.add(key);
    console.warn(
      `[cesium/next] ${twoCopiesMessage(
        field(held, "build", "an unknown build"),
        field(copy, "build", "an unknown build"),
      )}`,
    );
  } catch {
    // A frozen or hostile global object: the check is advisory.
  }
}
