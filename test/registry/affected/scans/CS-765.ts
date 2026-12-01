import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/coreEntryModules.test.ts",
    why: "walks the core entry's static import graph, which it doesn't import",
  },
] satisfies readonly Listed[];
