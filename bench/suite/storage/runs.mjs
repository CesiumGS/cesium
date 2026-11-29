// Runs in the store (CS-734): where a new run writes, and the union Dyno
// reads (legacy files and every device's folder in the store).
//
// A run on an enrolled device (CS-733) writes its record, summary and report
// to `store/runs/<device id>/` and its assets (filmstrips, reference images,
// FLIP heatmaps) as blobs, listed in the record's `blobs`. A run on a
// machine that isn't enrolled has no device ID to file it under, so it
// writes to the legacy results directory, as before. Legacy files are read
// and never moved or rewritten.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { parseRunId } from "../identity.mjs";
import { blobPath, ingestDirectory, mediaType } from "./blobs.mjs";
import { addToOutbox } from "./outbox.mjs";
import {
  deviceRunsDirectory,
  isDeviceId,
  runDirectories,
  stagingDirectory,
  storeOf,
} from "./paths.mjs";

/** File names a run folder may serve: a run's files, no paths. */
const SAFE_NAME = /^[\w@.+-]+$/;
const RUN_FILE = /^(.*?)(\.summary\.json|\.json|\.html|\.junit\.xml|\.md)$/;

/** The run ID of one of a run's file names, or undefined. */
export function runIdOfFile(name) {
  if (!SAFE_NAME.test(String(name)) || String(name).startsWith(".")) {
    return undefined;
  }
  const m = RUN_FILE.exec(name);
  return m && parseRunId(m[1]) ? m[1] : undefined;
}

/**
 * Where a new run goes. `device` is the run's `device` record; with an ID
 * the run goes to the store, without one to the legacy directory. Returns
 * { store, directory, assets, device }: `directory` for its files,
 * `assets` for the files it makes while running.
 */
export function runTarget({ results, device, id, images = false }) {
  const legacy = images ? join(results, "images") : results;
  if (!isDeviceId(device?.id)) {
    return { store: undefined, directory: legacy, assets: join(legacy, id) };
  }
  const store = storeOf(results);
  return {
    store,
    device: device.id,
    directory: deviceRunsDirectory(store, device.id, images),
    assets: stagingDirectory(store, id),
  };
}

/**
 * After a run: moves its assets into blobs (store runs only) and returns the
 * record's `blobs`, or undefined for a legacy run.
 */
export function settleAssets(target, keyring) {
  if (!target.store) {
    return undefined;
  }
  // The keyring is made only when a run has assets to name.
  return existsSync(target.assets)
    ? ingestDirectory(target.store, target.assets, keyring())
    : {};
}

/** Notes a store run's files, and its blobs, in the outbox. */
export function noteWritten(target, files, blobs = {}) {
  if (!target.store) {
    return;
  }
  addToOutbox(target.store, [
    ...files.map((f) => relative(target.store, f).replaceAll("\\", "/")),
    ...[...new Set(Object.values(blobs).map((b) => b.hash))].map(
      (h) => `blobs/${h}`,
    ),
  ]);
}

/**
 * The run files in the union, one per name (a name found twice reads from
 * the first folder: legacy, then the devices in order): Map name → path.
 * `filter` picks names (default: a run's record, `<id>.json`).
 */
export function unionFiles(results, { images = false, filter } = {}) {
  const pick =
    filter ?? ((n) => n.endsWith(".json") && parseRunId(n) !== undefined);
  const out = new Map();
  for (const directory of runDirectories(results, images)) {
    if (!existsSync(directory)) {
      continue;
    }
    for (const name of readdirSync(directory)) {
      if (!out.has(name) && pick(name)) {
        out.set(name, join(directory, name));
      }
    }
  }
  return out;
}

/**
 * `name` joined to `directory`, only when it is one plain file name that
 * stays inside it (no separator, no `..`) and, when it exists, still does
 * once symlinks are resolved; else undefined.
 */
export function inside(directory, name) {
  if (
    typeof name !== "string" ||
    basename(name) !== name ||
    name === "" ||
    name === "." ||
    name === ".."
  ) {
    return undefined;
  }
  const root = resolve(directory);
  const path = resolve(root, name);
  if (!path.startsWith(root + sep)) {
    return undefined;
  }
  let real;
  try {
    real = realpathSync(path);
  } catch {
    return path; // Nothing there (yet): nothing to follow.
  }
  return real.startsWith(realpathSync(root) + sep) ? path : undefined;
}

/**
 * Whether `name` is one of a run's files by its form alone: one safe name
 * with a run file's suffix. Looser than runIdOfFile, which also wants a
 * stamped run ID: `dyno result show` has always taken any safe ID, and
 * fixtures and older tools use plain ones.
 */
const runFileName = (name) =>
  SAFE_NAME.test(String(name)) &&
  !String(name).startsWith(".") &&
  RUN_FILE.test(String(name));

/** A run file's path in the union (`<id>.json`, `.summary.json`, `.html`, …), or undefined. */
export function findRunFile(results, name, { images = false } = {}) {
  if (!runFileName(name)) {
    return undefined;
  }
  for (const directory of runDirectories(results, images)) {
    const path = inside(directory, name);
    if (path && existsSync(path)) {
      return path;
    }
  }
  return undefined;
}

/**
 * Where one of a run's assets is: the blob its record lists, for a store
 * run, else the file in the legacy run's folder. Undefined when neither.
 */
export function findRunAsset(results, id, file, { images = false } = {}) {
  if (!parseRunId(id) || !SAFE_NAME.test(file) || file.startsWith(".")) {
    return undefined;
  }
  const legacyDir = images ? join(results, "images") : results;
  const record = findRunFile(results, `${id}.json`, { images });
  if (record && dirname(record) !== resolve(legacyDir)) {
    let blobs;
    try {
      blobs = JSON.parse(readFileSync(record, "utf8")).blobs;
    } catch {
      return undefined;
    }
    const entry =
      blobs && typeof blobs === "object" && Object.hasOwn(blobs, file)
        ? blobs[file]
        : undefined;
    // The media type comes from the file's name, never from the record: a
    // record from another device could otherwise declare text/html and run
    // script on Dyno's origin.
    const blob = entry && blobPath(storeOf(results), entry.hash);
    const path = blob && inside(dirname(blob), basename(blob));
    return path && existsSync(path)
      ? { path, type: mediaType(file) }
      : undefined;
  }
  const folder = inside(legacyDir, id);
  const legacy = folder && inside(folder, file);
  return legacy && existsSync(legacy)
    ? { path: legacy, type: mediaType(file) }
    : undefined;
}

/** Makes a run's folders before it writes. */
export function prepareTarget(target) {
  mkdirSync(target.directory, { recursive: true });
  mkdirSync(target.assets, { recursive: true });
}
