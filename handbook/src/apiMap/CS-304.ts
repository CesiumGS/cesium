import type { ApiRow } from "../apiMap.ts";

// USD's B-reps in the browser, and healing as a module (CS-304).
export default [
  {
    group: "picking",
    next: ["brep:BrepSource", "brep:toleranceHealer"],
    supporting: [
      "brep:BrepHealChange",
      "brep:BrepHealContext",
      "brep:BrepHealReport",
      "brep:BrepHealResult",
      "brep:BrepHealer",
      "brep:FromUsdOptions",
      "brep:ToleranceHealerOptions",
      "brep:UsdBrepRead",
      "brep:UsdBrepRefusal",
      "brep:UsdBrepResult",
      "brep:UsdPrimLike",
    ],
    status: "new",
    note: "`BrepSource.fromUsd` reads USD's BrepArray (NVIDIA's usd-brep schema) from a composed stage into the engine's B-rep form in the browser, with no kernel and no WebAssembly: it takes any reader's prims, projects pcurves when the file has no UV trim curves, refuses what it can't read with a reason, and charges every loop and allocation to a content budget. Healing is an optional module behind a seam: `toleranceHealer` widens tolerances to cover a file's small gaps and reports what it changed, and a kernel's healer can take its place. A draft before the API review.",
    source: "The design note docs/design/breps-and-geometry-queries.md",
  },
] satisfies readonly ApiRow[];
