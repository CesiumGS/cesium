import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/setupSky.test.ts",
    why: "reads setup's own script and usage line and the Dyno README as text, to check that `--no-sky` is named in both",
    inputs: ["scripts/setup.mjs", "tools/dyno/README.md"],
  },
] satisfies readonly Inputs[];
