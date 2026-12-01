import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/docsPage.test.ts",
    why: "walks every source under handbook/src for a bare `#/` link",
  },
] satisfies Listed[];
