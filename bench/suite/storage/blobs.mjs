// Blobs (CS-734): screenshots, FLIP heatmaps and traces, stored once under
// their keyed hash (seal.mjs, blobHash) in `<store>/blobs/`. Local copies are
// plain: the device's disk is trusted as it is today. A run's record lists
// the blobs it uses (`blobs`: file name → hash, bytes, media type), and Dyno
// serves a run's asset URL (`/bench-results/<run>/<file>`) from that list.
import { existsSync, lstatSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { blobHash, blobMatches } from "./seal.mjs";
import { isTemporary, writeDurable } from "./durable.mjs";
import { blobsDirectory } from "./paths.mjs";

const HASH = /^[0-9a-f]{64}$/;

export const MEDIA_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json",
  ".csv": "text/csv",
  ".txt": "text/plain",
  ".gz": "application/gzip",
};

export const mediaType = (file) =>
  MEDIA_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";

/** A blob's file in the store; undefined for anything that isn't a hash. */
export function blobPath(store, hash) {
  return HASH.test(String(hash)) ? join(blobsDirectory(store), hash) : undefined;
}

/**
 * Stores `bytes` as a blob and returns its hash. A blob already there with
 * the same size is the same bytes (its name is their keyed hash) and is
 * kept; one of another size is a torn write from a crash, and is replaced.
 */
export function putBlob(store, bytes, keyring) {
  const hash = blobHash(bytes, keyring);
  const file = blobPath(store, hash);
  const body = Buffer.from(bytes);
  let size;
  try {
    size = lstatSync(file).size;
  } catch {
    size = undefined;
  }
  if (size !== body.length) {
    writeDurable(file, body, { replace: size !== undefined });
  }
  return hash;
}

/**
 * A blob's bytes, or undefined when the store doesn't have it. With a
 * keyring, checks the bytes against the name and refuses ones that don't
 * match (a changed file).
 */
export function readBlob(store, hash, keyring) {
  const file = blobPath(store, hash);
  if (!file || !existsSync(file)) {
    return undefined;
  }
  const bytes = readFileSync(file);
  if (keyring && !blobMatches(hash, bytes, keyring)) {
    throw new Error(`blob ${hash.slice(0, 12)}… isn't the bytes its name says`);
  }
  return bytes;
}

/**
 * The plain files under a folder. Symlinks are neither followed nor taken
 * (a loop can't recurse, and nothing outside the folder becomes a blob);
 * leftover temporary files are skipped.
 */
function filesUnder(directory, out = []) {
  for (const name of readdirSync(directory).sort()) {
    const path = join(directory, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      filesUnder(path, out);
    } else if (stat.isFile() && !isTemporary(name)) {
      out.push(path);
    }
  }
  return out;
}

/**
 * Moves every file under `directory` (a run's staging folder) into the
 * store's blobs and removes the folder. Returns the run's blob list:
 * { "<path under the folder>": { hash, bytes, type } }.
 */
export function ingestDirectory(store, directory, keyring) {
  const blobs = {};
  if (!existsSync(directory)) {
    return blobs;
  }
  for (const file of filesUnder(directory)) {
    const bytes = readFileSync(file);
    const name = relative(directory, file).replaceAll("\\", "/");
    blobs[name] = {
      hash: putBlob(store, bytes, keyring),
      bytes: bytes.length,
      type: mediaType(name),
    };
  }
  rmSync(directory, { recursive: true, force: true });
  return blobs;
}
