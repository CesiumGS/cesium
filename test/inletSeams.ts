// Every seam's inlets, as the generated table (test/inletTable.test.ts) and
// the capability walk (test/capabilityWalk.test.ts) read them: each seam's
// table of `InletSpec`s, where its schemas live (CS-1512).
import type { SeamInlets } from "../packages/core/src/boundary/schema.ts";
import { FEATURE_INLETS } from "../packages/core/src/render/features/inlets.ts";
import { INLETS } from "../packages/core/src/source/inlets.ts";
import { RESOLVE } from "../packages/core/src/source/resolvers.ts";

export const INLET_SEAMS: readonly SeamInlets[] = [
  {
    seam: "The content-source seam",
    file: "packages/core/src/source/inlets.ts",
    inlets: Object.values(INLETS),
  },
  {
    seam: "A resolver's result",
    file: "packages/core/src/source/resolvers.ts",
    inlets: [RESOLVE],
  },
  {
    seam: "The render feature seam: the registrar and the stage handle",
    file: "packages/core/src/render/features/inlets.ts",
    inlets: Object.values(FEATURE_INLETS),
  },
];
