import type { Inputs } from "../../../affected.ts";

/** The shader module's WebAssembly, which `test/shaderModule.ts` reads for the emitter tests. */
const MODULE = ["cesium-runtime/wasm/cesium_shader.wasm"];

export default [
  {
    file: "test/corridorTable.test.ts",
    why: "validates or translates through the shader module, which test/shaderModule.ts loads from the committed WebAssembly",
    inputs: MODULE,
  },
  {
    file: "test/irGlsl.test.ts",
    why: "validates or translates through the shader module, which test/shaderModule.ts loads from the committed WebAssembly",
    inputs: MODULE,
  },
  {
    file: "test/irWgsl.test.ts",
    why: "validates or translates through the shader module, which test/shaderModule.ts loads from the committed WebAssembly",
    inputs: MODULE,
  },
  {
    file: "test/mathOps.test.ts",
    why: "validates or translates through the shader module, which test/shaderModule.ts loads from the committed WebAssembly",
    inputs: MODULE,
  },
  {
    file: "test/routeEmitters.test.ts",
    why: "validates or translates through the shader module, which test/shaderModule.ts loads from the committed WebAssembly",
    inputs: MODULE,
  },
  {
    file: "test/shaderModule.test.ts",
    why: "runs the committed shader module, checks its size record, and reads the shader crate's manifest and the workspace's lockfile and other manifests to hold naga to one pin",
    inputs: [
      ...MODULE,
      "cesium-runtime/wasm/cesium_shader.size.json",
      "cesium-runtime/wasm/cesium_runtime.wasm",
      "cesium-runtime/Cargo.lock",
      "cesium-runtime/crates/*/Cargo.toml",
    ],
  },
] satisfies readonly Inputs[];
