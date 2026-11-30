import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/occtGuard.test.ts",
    why: "walks every tracked file for an Open CASCADE build, and the examples' and packages' sources for its imports and URLs; reads each build config for the guard",
  },
  {
    file: "test/packageSet.test.ts",
    why: "reads every package's manifest and the Changesets config, to check the fixed group is the umbrella and what it depends on",
  },
] satisfies readonly Listed[];
