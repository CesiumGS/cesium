import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/releaseTools.test.ts",
    why: "reads the release scripts' and packSet's sources for a bare npm or pnpm spawn and for imports outside Node and scripts/release",
    inputs: [
      "scripts/packSet.mjs",
      "scripts/release/nodeTools.mjs",
      "scripts/release/record.mjs",
      "scripts/release/stage.mjs",
      "scripts/release/stageTarballs.mjs",
      "scripts/release/version.mjs",
    ],
  },
] satisfies readonly Inputs[];
