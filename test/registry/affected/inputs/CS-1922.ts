import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/dynoPickScene.test.ts",
    why: "reads the suite page's source (bench/suite/suite.ts) to check the order of the tune setting, the picks and the motion; the page needs a browser to run",
    inputs: ["bench/suite/suite.ts"],
  },
] satisfies readonly Inputs[];
