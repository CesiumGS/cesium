import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/setupStore.test.ts",
    why: "reads the sources of the scripts that pick a setup store, to check none names a home folder",
    inputs: [
      "scripts/slangTools.mjs",
      "scripts/smlibTools.mjs",
      "scripts/occtTools.mjs",
      "scripts/stepSamples.mjs",
      "scripts/frameData.mjs",
      "scripts/skyStore.mjs",
      "bench/suite/release.mjs",
    ],
  },
] satisfies readonly Inputs[];
