import type { BenchFragment } from "../types.ts";

export default {
  "bench/irWgsl.ts": [
    "core/gpu/centerPassProbe.ts",
    "core/ir/index.ts",
    "core/ir/readback.ts",
    "core/ir/wgslCases.ts",
    "core/transform/centerPass.ts",
    "core/transform/centerPassReadback.ts",
    "core/transform/compile.ts",
    "core/transform/routeReadback.ts",
    "core/transforms/routeCases.ts",
  ],
} satisfies BenchFragment;
