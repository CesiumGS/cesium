import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/gitattributes.test.ts",
    why: "copies .gitattributes into a temporary repository and asks git which line endings it gives text and binary files",
    inputs: [".gitattributes"],
  },
] satisfies readonly Inputs[];
