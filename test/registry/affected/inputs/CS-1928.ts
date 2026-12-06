import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeEphemerisRecord.test.ts",
    why: "reads cesium-runtime's ephemeris vector record, which the runtime's frames crate writes from hand-built kernels, and checks @cesium/frames' DAF, SPK and PCK readers, Chebyshev evaluation and Ephemeris against it",
    inputs: ["cesium-runtime/crates/frames/vectors/ephemeris.txt"],
  },
] satisfies readonly Inputs[];
