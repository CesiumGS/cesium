// The parts of the classification label (CS-737) that need nothing else of
// Dyno's: the label set, the store's default, a new run's label, where a
// result may go and what a git working tree is. storage/classification.mjs
// adds the parts that read and write events, and re-exports these.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import process from "node:process";

/** A label or destination that can't be used (the command's usage error). */
export class ClassificationError extends Error {}

/** The labels Dyno knows the meaning of. The set is open: see `parseLabel`. */
export const KNOWN_LABELS = ["confidential", "internal", "public"];

/** Where a result may go, widest first. */
export const DESTINATIONS = ["anywhere", "synced-store", "this-machine"];

/** What a run gets when nothing says otherwise (decision D3, option A). */
export const BUILT_IN_DEFAULT = Object.freeze({
  classification: "confidential",
  destination: "this-machine",
});

// Dyno's state folder, as paths.mjs says it (stateDirectory). Kept here so
// this file imports nothing of Dyno's: identity.mjs reads it, and paths.mjs
// reaches identity.mjs through devices.mjs. A test checks the two agree.
const stateFolder = (env) =>
  env.DYNO_STATE ?? join(homedir(), ".cesium-bench", "dyno");

export const WORD = /^[a-z][a-z0-9-]{0,39}$/;

/** A label from the open set: a short lowercase word. */
export function parseLabel(value, option = "classification") {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!WORD.test(text)) {
    throw new ClassificationError(
      `--${option}: a short lowercase word such as ${KNOWN_LABELS.join(", ")}`,
    );
  }
  return text;
}

/** A destination: one of `DESTINATIONS`. */
export function parseDestination(value, option = "destination") {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!DESTINATIONS.includes(text)) {
    throw new ClassificationError(
      `--${option}: one of ${DESTINATIONS.join(", ")}`,
    );
  }
  return text;
}

/**
 * The store's default label: `<state>/classification.json` when it exists
 * (a malformed one is an error, never a quiet fall back to something
 * wider), else the built-in default.
 */
export function storeDefault(env = process.env) {
  const file = join(stateFolder(env), "classification.json");
  if (!existsSync(file)) {
    return { ...BUILT_IN_DEFAULT };
  }
  let body;
  try {
    body = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new ClassificationError("the default label file is not valid JSON");
  }
  try {
    return {
      classification:
        body?.classification === undefined
          ? BUILT_IN_DEFAULT.classification
          : parseLabel(body.classification, "classification"),
      destination:
        body?.destination === undefined
          ? BUILT_IN_DEFAULT.destination
          : parseDestination(body.destination, "destination"),
    };
  } catch (error) {
    throw new ClassificationError(`the default label file: ${error.message}`);
  }
}

/**
 * The label a new run records, from `--classification` and `--destination`
 * over the store's default. Naming only a label keeps the default
 * destination: a label alone never widens where a result may go.
 */
export function resolveClassification(opts = {}, env = process.env) {
  const base = storeDefault(env);
  for (const name of ["classification", "destination"]) {
    if (opts[name] !== undefined && typeof opts[name] !== "string") {
      throw new ClassificationError(`--${name} needs a value`);
    }
  }
  return {
    classification:
      opts.classification === undefined
        ? base.classification
        : parseLabel(opts.classification),
    destination:
      opts.destination === undefined
        ? base.destination
        : parseDestination(opts.destination),
  };
}

/**
 * Whether a result labeled `destination` may go to `target` (a value of
 * `DESTINATIONS`). A destination Dyno doesn't know counts as the narrowest.
 */
export function mayGoTo(destination, target) {
  const rank = (d) => {
    const i = DESTINATIONS.indexOf(d);
    return i === -1 ? DESTINATIONS.length - 1 : i;
  };
  return rank(destination) <= rank(target);
}

/** Labels whose blobs may sit in a git working tree. Any other label may not. */
const GIT_TREE_LABELS = ["internal", "public"];

/** Whether a blob with this label may be written inside a git working tree. */
export const mayEnterGitTree = (classification) =>
  GIT_TREE_LABELS.includes(classification);

/**
 * The root of the git working tree that `path` is in (or would be in), or
 * undefined. Looks for a `.git` file or folder in the nearest existing
 * folder and each one above it, after following symlinks, so a link into a
 * repository is caught.
 */
export function gitWorkTreeOf(path) {
  let at = resolve(path);
  while (!existsSync(at)) {
    const up = dirname(at);
    if (up === at) {
      return undefined;
    }
    at = up;
  }
  at = realpathSync(at);
  const { root } = parse(at);
  for (;;) {
    if (existsSync(join(at, ".git"))) {
      return at;
    }
    if (at === root) {
      return undefined;
    }
    at = dirname(at);
  }
}
