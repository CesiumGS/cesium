import type { Breach } from "../types.ts";

export default {
  layer: "Scene core",
  leaks: { ["packages/core/src/scene/View.ts"]: ["FrameKey", "renderRoot"] },
  move: "`View.renderRoot` (internal) is how the frames module reads the render root through a view. Drop the field: `placementOf` takes the root as an argument, from `engine.cameras.root(view)`.",
  breaks:
    "One reader, `packages/frames/src/placementQuery.ts`, and 1 test; nothing public.",
} satisfies Breach;
