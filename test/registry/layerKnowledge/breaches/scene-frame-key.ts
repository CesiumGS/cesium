import type { Breach } from "../types.ts";

export default {
  layer: "Scene core",
  leaks: {
    ["packages/core/src/scene/World.ts"]: ["FrameKey"],
    ["packages/core/src/scene/pick.ts"]: ["FrameKey"],
    ["packages/core/src/scene/viewAnchors.ts"]: ["FrameKey"],
    ["packages/core/src/scene/world/clips.ts"]: ["FrameKey", "FrameResolver"],
    ["packages/core/src/scene/world/curvilinearClips.ts"]: [
      "FrameKey",
      "FrameResolver",
    ],
    ["packages/core/src/scene/world/nodeResolver.ts"]: [
      "FrameKey",
      "FrameResolver",
    ],
    ["packages/core/src/scene/world/types.ts"]: ["FrameKey"],
  },
  move: "The world holds a resolver of places, not of reference frames: move `FrameKey` and `FrameResolver` out of `camera/` into the scene core as `PlaceKey` and `PlaceResolver` (the same `{ name }` and the same methods), and let the camera layer alias them to the names its callers know.",
  breaks:
    "`FrameKey` and `FrameResolver` are exported (api/surface.txt); `FrameKey` is named by 5 files of frames, 1 of measure, 1 example and 9 tests, `FrameResolver` by 3 files of frames and 4 tests. An alias keeps them all.",
} satisfies Breach;
