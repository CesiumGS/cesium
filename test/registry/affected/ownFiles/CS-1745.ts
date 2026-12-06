import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/tidalData.test.ts",
    why: "reads the folders it makes, and scripts/tidalRegions.mjs, which it imports",
  },
] satisfies readonly Listed[];
