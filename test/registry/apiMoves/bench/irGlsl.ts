import type { BenchFragment } from "../types.ts";

export default {
  "bench/irGlsl.ts": [
    "core/ir/index.ts",
    "core/ir/nagaVertex.ts",
    "core/ir/readback.ts",
    "core/ir/wgslCases.ts",
    "core/transform/routeReadback.ts",
    "core/transforms/routeCases.ts",
  ],
} satisfies BenchFragment;
