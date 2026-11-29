import type { MoveFragment } from "../types.ts";

export default {
  list: "DEMOTE",
  move: {
    id: "D4",
    title: "`Trajectory.velocitySigma`",
    today:
      "A public method beside `positionSigma`: the 1σ velocity uncertainty from the same covariance epochs. The frames explorer's one-path scenario states a speed's accuracy with it.",
    move: "Keep it: it is the trajectory's accuracy query for velocity, which every app showing a speed needs. Not a demotion.",
    breaks: "Demoting it would break the frames explorer's one-path scenario.",
    evidence: [
      {
        file: "packages/frames/src/trajectory/Trajectory.ts",
        text: "velocitySigma(instant: Instant): number | undefined {",
      },
    ],
    surface: [{ entry: "@cesium/frames", name: "Trajectory", exported: true }],
    users: {
      pattern: /\.velocitySigma\(/,
      files: ["examples/frames-explorer/scenarios/onePath.ts"],
    },
  },
} satisfies MoveFragment;
