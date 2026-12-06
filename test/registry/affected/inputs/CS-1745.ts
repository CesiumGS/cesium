import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/setupHelp.test.ts",
    why: "reads setup's own sources as text, to check that its usage names every flag they read, and runs setup with --help",
    inputs: [
      "scripts/setup.mjs",
      "scripts/setupSky.mjs",
      "scripts/tidalData.mjs",
    ],
  },
] satisfies readonly Inputs[];
