import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/evaluationToken.test.ts",
    why: "reads bench/suite/ionToken.ts's text to check it no longer imports 1.x's Ion.js as `?raw`, and the pinned 1.x's Core/Ion.js",
    inputs: [
      "bench/suite/ionToken.ts",
      "bench/suite/evaluationToken.mjs",
      "bench/suite/pinned1x.mjs",
    ],
  },
] satisfies readonly Inputs[];
