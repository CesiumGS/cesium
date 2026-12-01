import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/docsFigures.test.ts",
    why: "reads the Docs page's gate (Docs.tsx) to check it imports no tab or figure statically",
    inputs: ["bench/suite/views/Docs.tsx"],
  },
  {
    file: "test/nodeTools.test.ts",
    why: "reads the packed checks (scripts/build/pack.mjs) for a bare npm or .bin spawn",
    inputs: ["scripts/build/pack.mjs"],
  },
] satisfies readonly Inputs[];
