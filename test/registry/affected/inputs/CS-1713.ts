import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/ionPublic.test.ts",
    why: "reads the viewer page's host and the gallery's and example driver's sources, to check that each asks ion through the evaluation-token-first helpers",
    inputs: [
      "bench/suite/views/viewerHost.ts",
      "bench/suite/views/Examples.tsx",
      "bench/suite/exampleDriver.ts",
    ],
  },
] satisfies readonly Inputs[];
