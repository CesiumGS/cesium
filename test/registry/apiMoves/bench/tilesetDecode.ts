import type { BenchFragment } from "../types.ts";

// CS-1437: the tileset decode's Lab harness runs the engine's decode job on
// its content worker and reads the table, as the engine does.
export default {
  "bench/tilesetDecode.ts": [
    "core/io/WorkerPool.ts",
    "core/io/stylingRuntime.ts",
    "core/io/tilesetDecode.ts",
    "core/streaming/tileTable.ts",
  ],
} satisfies BenchFragment;
