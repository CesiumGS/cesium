// The shader module (CS-57): cesium-runtime's naga at its one pinned version,
// built as WebAssembly, loaded here from the committed bytes. Tests validate
// emitted WGSL and write GLSL ES through it. It replaces the naga-wasm dev
// dependency, which was a different naga build.
import { readFile } from "node:fs/promises";
import { loadShaderModule } from "../cesium-runtime/wasm/cesium_shader.js";

// After a WebAssembly trap the module marks its instance dead, rethrows, and
// starts a fresh instance on the next call, so one trap fails one test only.
export const naga = await loadShaderModule(
  await readFile(
    new URL("../cesium-runtime/wasm/cesium_shader.wasm", import.meta.url),
  ),
);
