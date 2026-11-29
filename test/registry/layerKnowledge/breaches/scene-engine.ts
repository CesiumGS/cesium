import type { Breach } from "../types.ts";

export default {
  layer: "Scene core",
  leaks: { ["packages/core/src/scene/Engine.ts"]: ["FrameKey", "CameraLayer"] },
  move: "The engine is the composition root that builds the camera layer and the world's resolver: it isn't a row of section 7.2's table. Name it as the host in the table, or move the wiring into a `createEngine` in the umbrella. Its `frame?: FrameKey` options become `PlaceKey` with the rest.",
  breaks:
    "`Engine.cameras` (a `CameraLayer`) is public: 13 examples and 2 files of ui call `cameras.setRig`.",
} satisfies Breach;
