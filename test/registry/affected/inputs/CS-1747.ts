import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/dynoMeasureHooks.test.ts",
    why: "runs the old entry points bench/run.mjs and bench/suite/cli.mjs, and a small script that imports withReservation from measure.mjs, in child processes, to show each runs inside the reservation and that a signal still releases",
    inputs: [
      "bench/run.mjs",
      "bench/suite/cli.mjs",
      "bench/suite/commands/measure.mjs",
    ],
  },
] satisfies readonly Inputs[];
