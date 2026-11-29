import type { BenchFragment } from "../types.ts";

export default {
  "bench/suite/exampleDriver.ts": [
    "core/core/disposeShim.ts",
    "core/scene/shadowTuning.ts",
    "ui/sseProbe.ts",
  ],
} satisfies BenchFragment;
