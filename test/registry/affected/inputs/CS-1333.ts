import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/glyphSpike.test.ts",
    why: "reads Cascadia Code's TrueType file as bytes, the font CS-1333's glyph spike draws, to check the spike's outlines, words, reference and field on it",
    inputs: [
      "apps/sandcastle/public/fonts/Cascadia_Code/static/CascadiaCode-Regular.ttf",
    ],
  },
] satisfies readonly Inputs[];
