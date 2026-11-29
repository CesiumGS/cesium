import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P3",
    title: "App-defined reference frames with their accuracy",
    today:
      "Public: a `Frame` takes `accuracy` (a `FrameAccuracy`, or a function of the instant). The frames explorer defines its sites, the drone, the ship and the robot arm's joints through it, and states each figure with its source in `scenarios/stated.ts`. The one gap is P1's note field.",
    move: "No move beyond P1. Keep `FrameOptions.accuracy` as it is, and mark it stable in the review's tier pass.",
    breaks: "Nothing.",
    evidence: [
      { file: "packages/frames/src/Frame.ts", text: "accuracy?:" },
      {
        file: "examples/frames-explorer/scenarios/stated.ts",
        text: "export const DSN_STATION_ACCURACY: EdgeAccuracy = {",
      },
    ],
    surface: [
      { entry: "@cesium/frames", name: "FrameOptions", exported: true },
    ],
  },
} satisfies MoveFragment;
