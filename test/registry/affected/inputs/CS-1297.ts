import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/projectiveOcclusionLights.test.ts",
    why: "reads shaders as text, to check that its CPU models of lights.slang's assign, surface.slang's froxel lookup and hzbTest.slang's box test are their arithmetic; and reads the Slang reflection of the occlusion cull and the query, and occlusionPass.ts, to tie the uniform structs' sizes and offsets to what the TypeScript writes",
    inputs: [
      "packages/core/src/shaders/lights.slang",
      "packages/core/src/shaders/surface.slang",
      "packages/core/src/shaders/hzbTest.slang",
      "packages/core/src/shaders/generated/cull.json",
      "packages/core/src/shaders/generated/occlusionQuery.json",
      "packages/core/src/render/view/occlusionPass.ts",
    ],
  },
] satisfies readonly Inputs[];
