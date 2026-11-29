import type { BenchFragment } from "../types.ts";

export default {
  "bench/suite/suite.ts": [
    "core/scene/uploadPacing.ts",
    "core/streaming/occlusion.ts",
    "core/streaming/volumes.ts",
  ],
} satisfies BenchFragment;
