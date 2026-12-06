import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/tileTable.test.ts",
    why: "decodes every tileset JSON among the test fixtures through the runtime and the old path, and compares the tiles",
    inputs: ["test/fixtures/**"],
  },
  {
    file: "test/tileTableWorker.test.ts",
    why: "runs the runtime's tileset decode job type and its WebAssembly module on the decoder host fixture's worker threads",
    inputs: [
      "cesium-runtime/wasm/**",
      "packages/core/package.json",
      "test/fixtures/sources/**",
    ],
  },
] satisfies readonly Inputs[];
