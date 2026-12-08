import type { BenchFragment } from "../types.ts";

// CS-2004: the runtime module's Lab harness runs the engine's worker pool and
// its runtime jobs (the tileset decode, the glyph table and the label job) on
// a new pool, as the engine does.
export default {
  "bench/runtimeModule.ts": [
    "core/io/WorkerPool.ts",
    "core/io/stylingRuntime.ts",
    "core/io/tilesetDecode.ts",
  ],
} satisfies BenchFragment;
