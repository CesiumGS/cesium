import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/dynoMeasureHooks.test.ts",
    why: "runs `dyno lab` and `dyno suite run` (bench/dyno.mjs), and a small script that imports withReservation from measure.mjs, in child processes, to show each runs inside the reservation and that a signal still releases",
    inputs: ["bench/dyno.mjs", "bench/suite/commands/measure.mjs"],
  },
] satisfies readonly Inputs[];
