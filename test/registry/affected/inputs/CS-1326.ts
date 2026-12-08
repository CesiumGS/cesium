import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/stylingRuntimeText.test.ts",
    why: "reads the runtime's WebAssembly package (its module, job types and default font) and the shared decoder-host thread",
    inputs: ["cesium-runtime/wasm/**", "test/fixtures/sources/**"],
  },
] satisfies readonly Inputs[];
