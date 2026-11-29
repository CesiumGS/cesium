import type { MoveFragment } from "../types.ts";

export default {
  list: "DEMOTE",
  move: {
    id: "D1",
    title: "`LEVEL_ZERO_ERROR`",
    today:
      "Done: CS-977 took it out of the core's entry point. The frames explorer's test hill keeps its own copy, which says where the value comes from.",
    move: "None left.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "examples/frames-explorer/scenarios/testHill.ts",
        text: "export const LEVEL_ZERO_ERROR =",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "LEVEL_ZERO_ERROR", exported: false },
    ],
  },
} satisfies MoveFragment;
