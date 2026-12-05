import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/dynoMeasureStall.test.ts",
    why: "runs bench/dyno.mjs, and small scripts that import the token store and the run lock, in child processes, to mark a measurement running from a second worktree and to free a stalled run's lock",
    inputs: [
      "bench/dyno.mjs",
      "bench/suite/headlessToken.mjs",
      "bench/suite/runLock.mjs",
    ],
  },
] satisfies readonly Inputs[];
