import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeTimeRecord.test.ts",
    why: "reads cesium-runtime's time vector record, which the runtime's frames crate writes, and checks @cesium/time's leap-second table and conversions against it",
    inputs: ["cesium-runtime/crates/frames/vectors/time.txt"],
  },
] satisfies readonly Inputs[];
