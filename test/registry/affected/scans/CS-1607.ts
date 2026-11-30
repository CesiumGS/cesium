import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/pickSeam.test.ts",
    why: "walks packages/core/src for picks settled outside the pick query service and pick readbacks outside the renderer",
  },
] satisfies readonly Listed[];
