import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeSourceFramework.test.ts",
    why: "reads the runtime's WebAssembly package (the module, its job types and its decoded-tile reader) and core's manifest, and runs the decoder host fixture on worker threads",
    inputs: [
      "cesium-runtime/wasm/**",
      "packages/core/package.json",
      "test/fixtures/sources/**",
    ],
  },
] satisfies readonly Inputs[];
