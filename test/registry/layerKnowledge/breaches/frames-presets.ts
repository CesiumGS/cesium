import type { Breach } from "../types.ts";

export default {
  layer: "Frames module",
  leaks: { "packages/frames/src/presets.ts": ["Rig"] },
  move: "The rig presets (section 9.2) are rig data built from two-vector reference frames, so they know `Rig`. Either the table lets the frames module know the rig's shape (a data type), or the presets move to the camera layer's side (`@cesium/ui`, or an entry of `@cesium/core` that takes reference frames as arguments).",
  breaks:
    "`rigPreset` and its types are exported by `@cesium/frames`; its callers are 3 tests, no example and no file of ui.",
} satisfies Breach;
