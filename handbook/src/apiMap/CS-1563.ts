import type { ApiRow } from "../apiMap.ts";

// A placed model's glTF nodes as named parts, and its animations on the
// scene clock (CS-1563).
export default [
  {
    group: "models",
    old: [
      "ModelAnimation",
      "ModelAnimationCollection",
      "ModelAnimationLoop",
      "ModelNode",
    ],
    next: ["ModelPart", "ModelAnimation"],
    supporting: ["ModelPlacement"],
    status: "changed",
    note: "A placement's glTF nodes are parts named by path (`placement.part(\"/body/Door\")`), each with a matrix, show, tint and opacity that the placement holds, so two placements of one model differ. Its animations (`placement.animations`) play per placement on the world's scene clock rather than on a clock of their own: `play`, `pause`, `stop`, `rate`, `timeOffset` (a time offset on the scene clock) and `loop` take the place of 1.x's start and stop times, multiplier and loop enum, and scrubbing the clock scrubs them. Only node translation, rotation and scale play yet; skins and morph targets are later. The API review (CS-102) names these.",
  },
] satisfies readonly ApiRow[];
