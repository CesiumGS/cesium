import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/dynoRunLock.test.ts",
    why: "reads only the lock files it makes",
  },
  {
    file: "test/dynoRuns.test.ts",
    why: "reads only the results folders it makes",
  },
  { file: "test/frameJumps.test.ts", why: "reads only the folders it makes" },
] satisfies readonly Listed[];
