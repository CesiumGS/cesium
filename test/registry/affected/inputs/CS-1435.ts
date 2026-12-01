import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeLayering.test.ts",
    why: "reads each crate's Cargo.toml under cesium-runtime/crates for the layering of the workspace's crates",
    inputs: ["cesium-runtime/crates/*/Cargo.toml"],
  },
] satisfies readonly Inputs[];
