import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeSourceReaders.test.ts",
    why: "reads the runtime's WebAssembly package, core's manifest and the source readers' recorded tile and archive, and runs the decoder host fixture on worker threads",
    inputs: [
      "cesium-runtime/wasm/**",
      "cesium-runtime/crates/source/fixtures/**",
      "packages/core/package.json",
      "test/fixtures/sources/**",
    ],
  },
] satisfies readonly Inputs[];
