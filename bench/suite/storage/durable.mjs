// Crash-safe writes for the store (CS-734): a file is written whole to a
// temporary name beside its place, flushed to disk, then linked into place
// (never replacing one that is there) or renamed over it, and its folder is
// flushed so the new name survives a power loss. A reader never sees half a
// file under the real name; a crash leaves at most a `.tmp` file, which every
// reader skips.
import { randomBytes } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";

/** Flushes a folder's entries (where the platform can; Windows can't open one). */
function syncFolder(folder) {
  let fd;
  try {
    fd = openSync(folder, "r");
    fsyncSync(fd);
  } catch {
    // Not supported here: the file itself was flushed.
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
    }
  }
}

/**
 * Writes `bytes` to `path` crash-safely. With `replace`, an existing file is
 * replaced whole; without it, an existing file wins and nothing changes.
 * Returns whether this call's bytes are now at `path`.
 */
export function writeDurable(path, bytes, { mode = 0o644, replace = false } = {}) {
  const folder = dirname(path);
  mkdirSync(folder, { recursive: true });
  const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  let placed = false;
  try {
    const fd = openSync(temporary, "wx", mode);
    try {
      const body = Buffer.from(bytes);
      let written = 0;
      while (written < body.length) {
        written += writeSync(fd, body, written, body.length - written);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (replace) {
      renameSync(temporary, path);
      placed = true;
    } else {
      try {
        // A link fails when the file exists: two first writers can't both win.
        linkSync(temporary, path);
        placed = true;
      } catch (error) {
        if (error.code !== "EEXIST") {
          throw error;
        }
      }
    }
    syncFolder(folder);
  } finally {
    rmSync(temporary, { force: true });
  }
  return placed;
}

/** Whether a name in a store folder is a leftover temporary file. */
export const isTemporary = (name) => String(name).endsWith(".tmp");
