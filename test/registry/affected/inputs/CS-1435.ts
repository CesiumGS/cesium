import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeLayering.test.ts",
    why: "reads each crate's Cargo.toml under cesium-runtime/crates for the layering of the workspace's crates, through cesium-runtime/scripts/layering.mjs, which builds the paths from a folder listing the detector can't see (CS-2008)",
    inputs: ["cesium-runtime/crates/*/Cargo.toml"],
    hand: true,
  },
] satisfies readonly Inputs[];
