import type { Breach } from "../types.ts";

export default {
  layer: "Frames module",
  leaks: { "packages/frames/src/attachSky.ts": ["Engine"] },
  move: "`attachSky(engine, …)` hands the sky to an engine: take the narrow interface it uses (the sky registry and the clock), not `Engine`, so the module stays free of the engine class.",
  breaks:
    "`attachSky` is exported by `@cesium/frames`; its callers are 3 files of ui and 3 tests, and they pass an engine, which still fits.",
} satisfies Breach;
