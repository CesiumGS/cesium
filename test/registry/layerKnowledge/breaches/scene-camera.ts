import type { Breach } from "../types.ts";

export default {
  layer: "Scene core",
  leaks: {
    ["packages/core/src/scene/Camera.ts"]: ["FrameKey", "referenceFrame"],
  },
  move: "`Camera.record` and `CameraRecord.referenceFrame` label a pose with the reference frame it is in: take and return a `PlaceKey` (`root`), or move `record` to the camera layer, which is the one that knows the root.",
  breaks:
    "`CameraRecord.referenceFrame` is read by 3 tests; `Camera.record` is called by `View`, the engine's sources, the pick readback and `test/cameraRecord.test.ts`.",
} satisfies Breach;
