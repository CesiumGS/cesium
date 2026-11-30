// The affected-tests gate's lists, from the fragments in `scans/`, `inputs/`
// and `ownFiles/` (CS-1602). Each fragment's default export is a list of
// entries (`Listed`, or `Inputs` for `inputs/`), so a branch that adds a test
// reading the repository's files adds a fragment named for its item and edits
// no list that a sibling branch edits. test/affected.ts says what each list
// means.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Inputs, Listed } from "../../affected.ts";
import { loadFragments } from "../fragments.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

/** The lists, read from their folders (this one, or a copy). */
export async function loadAffectedLists(root = here): Promise<{
  readonly scans: readonly Listed[];
  readonly inputs: readonly Inputs[];
  readonly ownFiles: readonly Listed[];
  /** Each test file's fragments, as `scans/CS-1480.ts`, so a failure says what to edit. */
  readonly fragmentsOf: ReadonlyMap<string, readonly string[]>;
}> {
  const [scans, inputs, ownFiles] = await Promise.all([
    loadFragments<readonly Listed[]>(join(root, "scans")),
    loadFragments<readonly Inputs[]>(join(root, "inputs")),
    loadFragments<readonly Listed[]>(join(root, "ownFiles")),
  ]);
  const fragmentsOf = new Map<string, string[]>();
  for (const [list, fragments] of [
    ["scans", scans],
    ["inputs", inputs],
    ["ownFiles", ownFiles],
  ] as const) {
    for (const { file, rows } of fragments) {
      for (const entry of rows) {
        fragmentsOf.set(entry.file, [
          ...(fragmentsOf.get(entry.file) ?? []),
          `${list}/${file}`,
        ]);
      }
    }
  }
  return {
    scans: scans.flatMap((f) => f.rows),
    inputs: inputs.flatMap((f) => f.rows),
    ownFiles: ownFiles.flatMap((f) => f.rows),
    fragmentsOf,
  };
}
