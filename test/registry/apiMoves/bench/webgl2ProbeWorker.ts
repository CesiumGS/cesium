import type { BenchFragment } from "../types.ts";

export default {
  "bench/webgl2ProbeWorker.ts": [
    "core/scene/deviceChoice.ts",
    "core/webgl2/probe.ts",
  ],
} satisfies BenchFragment;
