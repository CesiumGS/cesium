import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/displaySeam.test.ts",
    why: "walks every package's sources for URLs shown raw in messages",
  },
] satisfies readonly Listed[];
