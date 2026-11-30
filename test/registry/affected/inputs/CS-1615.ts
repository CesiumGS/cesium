import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/emittedDeclarations.test.ts",
    why: "the emit cache's identity reads every package's package.json (a manifest change runs the full suite); its other reads are the temporary folders it makes",
    inputs: [],
  },
] satisfies readonly Inputs[];
