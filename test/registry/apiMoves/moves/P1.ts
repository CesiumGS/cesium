import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P1",
    title: "The accuracy types and their composition",
    today:
      "The types are public: `AccuracyStatement` and `AccuracyTerm` from measure, `FrameAccuracy`, `pointAccuracy` and `separationAccuracy` from frames. What is missing is the composition an app asks for: the accuracy of a point expressed in another reference frame. The frames explorer gets it by measuring from the point to the other reference frame's origin and keeping only the accuracy (`composed.ts`), and states each of its own edges with an `EdgeAccuracy` that adds a short note to `FrameAccuracy` (`tree.ts`).",
    move: "Add an `accuracyIn(point, reference, instant)` to `@cesium/frames` that returns an `AccuracyStatement` (the carried-forward `accuracyOf` on `pointAccuracy`, frames-5 section 16), and a `short` note on `FrameAccuracy`. Mark both experimental.",
    breaks:
      "Nothing breaks: an addition. The frames explorer's `composed.ts` can drop its measuring workaround, and its `EdgeAccuracy` becomes `FrameAccuracy`.",
    evidence: [
      {
        file: "examples/frames-explorer/composed.ts",
        text: "return measure(a, b, instant, frames).accuracy;",
      },
      {
        file: "examples/frames-explorer/tree.ts",
        text: "export interface EdgeAccuracy extends FrameAccuracy {",
      },
    ],
    surface: [
      { entry: "@cesium/measure", name: "AccuracyStatement", exported: true },
      { entry: "@cesium/frames", name: "pointAccuracy", exported: true },
      { entry: "@cesium/frames", name: "FrameAccuracy", exported: true },
      { entry: "@cesium/measure", name: "accuracyOf", exported: false },
    ],
  },
} satisfies MoveFragment;
