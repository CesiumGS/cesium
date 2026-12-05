import type { Inputs } from "../../../affected.ts";

const SHADERS = "packages/core/src/shaders";

export default [
  {
    file: "test/terrainSeamsShader.test.ts",
    why: "reads surface.slang, cull.slang, common.slang and the generated cull WGSL as text, to check a skirt comes off only on the exact path",
    inputs: [
      `${SHADERS}/surface.slang`,
      `${SHADERS}/cull.slang`,
      `${SHADERS}/common.slang`,
      `${SHADERS}/generated/cull.wgsl`,
    ],
  },
] satisfies readonly Inputs[];
