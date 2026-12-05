import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/hostFixture.test.ts",
    why: "copies the host's own sources (test/hostFixture) into the app it installs the packed set into, and bundles and runs them",
    inputs: ["test/hostFixture/**"],
  },
] satisfies readonly Inputs[];
