// The camera chain's registry rows, from the fragments in `breaches/` (the
// breaches of today, one file each) and `outside/` (the core's folders that
// are no layer, one file each).
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadFragments } from "../fragments.ts";
import type { Breach, Outside } from "./types.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

/** The registry's rows, read from its folder (this one, or a copy). */
export async function loadLayerKnowledge(root = here): Promise<{
  readonly known: readonly Breach[];
  readonly outside: readonly Outside[];
}> {
  const [breaches, outside] = await Promise.all([
    loadFragments<Breach>(join(root, "breaches")),
    loadFragments<Outside>(join(root, "outside")),
  ]);
  return {
    known: breaches.map((f) => f.rows),
    outside: outside.map((f) => f.rows),
  };
}
