import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeMathRecord.test.ts",
    why: "reads cesium-runtime's geodetic vector record, which the runtime's math crate writes, and checks 2.0's ellipsoid and east-north-up math against it",
    inputs: ["cesium-runtime/crates/math/vectors/geodetic.txt"],
  },
] satisfies readonly Inputs[];
