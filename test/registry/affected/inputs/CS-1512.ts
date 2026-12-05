import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/inletTable.test.ts",
    why: "reads docs/design/trust-boundary.md, whose inlet table it checks against the annotations it generates from",
    inputs: ["docs/design/trust-boundary.md"],
  },
] satisfies readonly Inputs[];
