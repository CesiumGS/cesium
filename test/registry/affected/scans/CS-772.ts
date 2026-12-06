import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/dynoCommandNames.test.ts",
    why: "walks the text of bench/suite, the handbook's sources, the umbrella README and the dyno skill, which it doesn't import",
  },
] satisfies readonly Listed[];
