import type { BenchFragment } from "../types.ts";

export default {
  "bench/stylingRuntime.ts": [
    "core/io/WorkerPool.ts",
    "core/io/stylingRuntime.ts",
  ],
} satisfies BenchFragment;
