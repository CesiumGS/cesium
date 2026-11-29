// How a registry test reads its rows (CS-1496). A registry is a table that a
// test checks against the source: every thread kind, every public type, every
// folder of a layer. One shared table made sibling branches conflict, and
// each merge turned a sibling's new row red or green. So each registry is a
// folder of fragments, one file per item or module, and this reads them.
//
// A fragment is a `.ts` file whose default export is its rows. It imports
// types only (`import type`), so it loads from any folder. A branch adds a
// fragment of its own and never edits another branch's file. The fragments
// load in file-name order, and a row two fragments list is reported by the
// registry's own check (the protocol table's `duplicated`, `duplicateKeys`
// for the records). A file that isn't a fragment, or a folder that isn't
// there, fails the load.
import { readdirSync, type Dirent } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** One fragment: the file it came from, and its rows. */
export interface Fragment<T> {
  /** The file's name in its folder, for a failure message. */
  readonly file: string;
  readonly rows: T;
}

/**
 * Every fragment in `dir`, in file-name order. A fragment is a `.ts` file, so
 * anything else in the folder (a `.mts`, `.js` or `.tsx` file, a subfolder)
 * throws instead of being skipped, and so does a folder that isn't there,
 * unless the caller says `optional`: a renamed folder would otherwise read as
 * no rows. A name that starts with "." is the system's (a `.DS_Store`) and is
 * left alone.
 */
export async function loadFragments<T>(
  dir: string,
  { optional = false }: { readonly optional?: boolean } = {},
): Promise<Fragment<T>[]> {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw new Error(`The registry folder ${dir} can't be read`, {
      cause: error,
    });
  }
  // A name that starts with "." is the system's, not a fragment (a `.DS_Store`).
  const stray = entries.filter(
    (entry) =>
      !entry.name.startsWith(".") &&
      (!entry.isFile() || !entry.name.endsWith(".ts")),
  );
  if (stray.length > 0) {
    throw new Error(
      `${dir} holds ${stray.map((e) => e.name).join(", ")}: a fragment is a .ts file, and a folder of them has no subfolders`,
    );
  }
  const names = entries
    .map((entry) => entry.name)
    .filter((name) => !name.startsWith("."));
  names.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return Promise.all(
    names.map(async (file) => {
      const loaded = (await import(pathToFileURL(join(dir, file)).href)) as {
        default: T;
      };
      return { file, rows: loaded.default };
    }),
  );
}

/** Records the fragments share, joined, and the keys more than one fragment lists. */
export interface Joined<V> {
  readonly joined: Record<string, V>;
  /** Each key listed twice, with the files that list it. */
  readonly duplicateKeys: string[];
}

/** Joins fragments that are records, keeping the first row of a key and naming the repeats. */
export function joinRecords<V>(
  fragments: readonly Fragment<Readonly<Record<string, V>>>[],
): Joined<V> {
  const joined: Record<string, V> = {};
  const where = new Map<string, string[]>();
  for (const { file, rows } of fragments) {
    for (const [key, value] of Object.entries(rows)) {
      where.set(key, [...(where.get(key) ?? []), file]);
      if (!(key in joined)) {
        joined[key] = value;
      }
    }
  }
  const duplicateKeys = [...where]
    .filter(([, files]) => files.length > 1)
    .map(([key, files]) => `${key} is in ${files.join(" and ")}`);
  return { joined, duplicateKeys };
}
