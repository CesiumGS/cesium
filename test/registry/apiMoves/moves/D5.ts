import type { MoveFragment } from "../types.ts";

export default {
  list: "DEMOTE",
  move: {
    id: "D5",
    title: "The stress context's getters",
    today:
      "Not an export: the stress context is the frames explorer's own (`stress/runner.ts`), and its `frames` getter is enumerable now, as the carried-forward item asked.",
    move: "None: there is nothing in a package to demote. Close it.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "examples/frames-explorer/stress/runner.ts",
        text: "export interface StressContext extends DataContext {",
      },
      {
        file: "examples/frames-explorer/stress/runner.ts",
        text: 'ctx: Object.defineProperty(ctxFor, "frames", {',
      },
    ],
    surface: [
      { entry: "@cesium/frames", name: "StressContext", exported: false },
    ],
  },
} satisfies MoveFragment;
