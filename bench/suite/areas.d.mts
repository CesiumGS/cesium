// Types for areas.mjs (the parts TypeScript callers use).
import type { Catalog } from "./manifest.d.mts";
import type { Scene } from "./schema.ts";

/** The scenes of `areaIds`, in catalog order. */
export function scenesFor(catalog: Catalog, areaIds: string[]): Scene[];
/** The scenes a run takes when `--scenes` and the tier name none. */
export function defaultScenes(
  catalog: Catalog,
  tier: { id: string; allScenes?: boolean } | undefined,
  areaIds: string[] | undefined,
): Scene[];
