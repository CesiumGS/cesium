import type { BenchFragment } from "../types.ts";

export default {
  "bench/webgl2Probe.ts": [
    "core/profile/personas.ts",
    "core/profile/webgl2Facts.ts",
    "core/scene/deviceChoice.ts",
    "core/webgl2/probe.ts",
  ],
} satisfies BenchFragment;
