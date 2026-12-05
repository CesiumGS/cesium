import type { BenchFragment } from "../types.ts";

export default {
  "bench/suite/exampleDriver.ts": [
    "core/core/disposeShim.ts",
    "core/scene/revisions.ts",
    "core/scene/shadowTuning.ts",
    "ui/sseProbe.ts",
    "ui/viewerGlobe.ts",
  ],
} satisfies BenchFragment;
