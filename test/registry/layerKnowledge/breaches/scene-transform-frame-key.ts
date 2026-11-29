import type { Breach } from "../types.ts";

export default {
  layer: "Scene core",
  leaks: {
    ["packages/core/src/scene/World.ts"]: ["TransformFrameKey"],
    ["packages/core/src/scene/world/transforms.ts"]: ["TransformFrameKey"],
    ["packages/core/src/scene/world/types.ts"]: ["TransformFrameKey"],
    ["packages/core/src/scene/world/worldScene.ts"]: ["TransformFrameKey"],
  },
  move: "`World.frameOf` hands out a transform node as a reference frame: rename `TransformFrameKey` to `TransformPlace` (a `PlaceKey` for a node) and keep `frameOf` as an alias until the examples move.",
  breaks:
    "`TransformFrameKey` is exported; `World.frameOf` is called by 8 examples, 4 files of frames and 6 tests.",
} satisfies Breach;
