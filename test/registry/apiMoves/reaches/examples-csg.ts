import type { ReachFragment } from "../types.ts";

export default {
  "examples/csg/evaluator.ts": {
    names: [
      "FormBounds",
      "GpuPatches",
      "KernelClient",
      "KernelClientOptions",
      "KernelName",
      "SolidRecipe",
      "recipeLeaves",
    ],
    move: "P7",
  },
  "examples/csg/main.ts": {
    names: ["KernelCanceled", "KernelName"],
    move: "P7",
  },
  "examples/csg/preview.ts": { names: ["Primitive"], move: "P7" },
  "examples/csg/tree.ts": {
    names: [
      "BooleanOperation",
      "Placement",
      "Primitive",
      "SolidRecipe",
      "recipeLeaves",
    ],
    move: "P7",
  },
} satisfies ReachFragment;
