import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/typecheck.test.ts",
    why: "writes and reads the type-check configs it makes in a folder of its own; the planner's graph and files are fixtures, so only the script it runs matters",
    inputs: ["scripts/typecheck.mjs"],
  },
] satisfies readonly Inputs[];
