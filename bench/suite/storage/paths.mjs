// Where Dyno's results live, outside the repository (CS-734;
// docs/design/benchmark-devices-and-sharing.md, section 2, "Layout"):
//
//   <results>/                    legacy files: read, never moved or rewritten
//   <store>/
//     runs/<device id>/           this device's runs (record, summary, report)
//     runs/<device id>/images/    its image-check runs
//     events/<device id>/         judgments: triage, annotations, labels, pins,
//                                 approvals, one file per change
//     blobs/<keyed hash>          screenshots, heatmaps, traces, by keyed hash
//     staging/<run id>/           a run's assets while it runs
//     outbox.jsonl                what is written here and not yet uploaded
//   <DYNO_STATE>/secrets/store-keyring.json   the content and naming keys
//
// The results directory is BENCH_RESULTS, else ~/.cesium-bench/results. The
// store stays inside the place the user chose: with BENCH_RESULTS set, it is
// `<BENCH_RESULTS>/store`; with the default results directory, it is
// ~/.cesium-bench/store, where the datasets already live (store.mjs). So a
// test that points BENCH_RESULTS at a temporary folder gets its own store
// inside it, and a function given only the results directory finds the
// store. Legacy readers pick files by run ID, so a `store` folder among the
// results is ignored.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import process from "node:process";
import { DEVICE_ID } from "../devices.mjs";

const defaultResults = () => join(homedir(), ".cesium-bench", "results");

/** The results directory (BENCH_RESULTS, else ~/.cesium-bench/results). */
export const resultsDirectory = (env = process.env) =>
  env.BENCH_RESULTS ?? defaultResults();

/**
 * The store for a results directory: ~/.cesium-bench/store for the default
 * one, else the `store` folder inside it.
 */
export const storeOf = (results) =>
  resolve(results) === resolve(defaultResults())
    ? join(homedir(), ".cesium-bench", "store")
    : join(results, "store");

/**
 * A test for paths under a results directory that are the store's: the
 * results folder's static handler and its size leave them out, since only
 * the store's own middleware serves them (serve.mjs). Always false for the
 * default results folder, whose store is beside it.
 *
 * On macOS and Windows the comparison folds case: those file systems are
 * case-insensitive by default, so `Store/Blobs/…` opens the same file as
 * `store/blobs/…` and must not slip past (CS-1571). Folding where the file
 * system is case-sensitive too only hides a differently cased sibling,
 * which is the safe side. The static handler also passes the file's real
 * path (`realpathSync.native`), which the store's real path is compared with
 * (CS-1571). `platform` is a parameter so a test can pin it.
 */
export function storeExclusion(results, platform = process.platform) {
  const fold =
    platform === "darwin" || platform === "win32"
      ? (p) => p.toLowerCase()
      : (p) => p;
  const store = fold(resolve(storeOf(results)));
  return (path) => {
    const p = fold(resolve(path));
    if (p === store || p.startsWith(store + sep)) {
      return true;
    }
    // The store's real path, on disk's own spelling: a path that was
    // canonicalized with realpathSync.native is compared with it, so Unicode
    // case folding the fold above lacks (APFS opens `\u017Ftore/` as
    // `store/`) and a symlink into the store can't slip past. The store may
    // not exist yet: then only the spelling above applies.
    let real;
    try {
      real = fold(realpathSync.native(storeOf(results)));
    } catch {
      return false;
    }
    return p === real || p.startsWith(real + sep);
  };
}

/** The store for an environment. */
export const storeRoot = (env = process.env) =>
  storeOf(resultsDirectory(env));

/** Dyno's state folder (DYNO_STATE, else ~/.cesium-bench/dyno). */
export const stateDirectory = (env = process.env) =>
  env.DYNO_STATE ?? join(homedir(), ".cesium-bench", "dyno");

/** Whether `id` can name a device's folder (a CS-733 device ID). */
export const isDeviceId = (id) => DEVICE_ID.test(String(id ?? ""));

function deviceFolder(store, kind, device) {
  if (!isDeviceId(device)) {
    throw new Error(`not a device ID: ${String(device).slice(0, 40)}`);
  }
  return join(store, kind, device);
}

/** A device's run folder in a store (`images` for its image-check runs). */
export const deviceRunsDirectory = (store, device, images = false) =>
  images
    ? join(deviceFolder(store, "runs", device), "images")
    : deviceFolder(store, "runs", device);

/** A device's events folder in a store. */
export const deviceEventsDirectory = (store, device) =>
  deviceFolder(store, "events", device);

export const blobsDirectory = (store) => join(store, "blobs");
export const stagingDirectory = (store, id) => join(store, "staging", id);
export const outboxFile = (store) => join(store, "outbox.jsonl");

/** The device IDs with a folder under `store/<kind>/`, sorted. */
export function storeDevices(store, kind) {
  const root = join(store, kind);
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root).filter(isDeviceId).sort();
}

/**
 * The folders that hold runs, legacy first, then each device's in the store:
 * the union Dyno reads. `images` gives the image-check runs' folders.
 */
export function runDirectories(results, images = false) {
  const store = storeOf(results);
  return [
    images ? join(results, "images") : results,
    ...storeDevices(store, "runs").map((d) =>
      deviceRunsDirectory(store, d, images),
    ),
  ];
}
