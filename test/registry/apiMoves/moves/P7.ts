import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P7",
    title: "The B-rep kernel client and its recipes",
    today:
      "Four examples reach into `packages/core/src/brep/` for what no entry point exports: `KernelClient` and `KernelCanceled`, the recipe types (`Primitive`, `SolidRecipe`, `BooleanOperation`, `Placement`, `KernelName`, `KernelForm`, `recipeLeaves`; the kernel's `Placement`, not the scene's), `GpuPatches`, and `formBounds` with `FormBounds`. Any app that builds solids needs them.",
    move: "Export the kernel client, its recipe types and `formBounds` from an experimental entry point (`@cesium/core/brep`, or the main entry under the experimental tier). `GpuPatches` stays internal: the examples pass it through, and the client's result type can name it opaquely.",
    breaks:
      "Nothing breaks: an addition. The B-rep first look, the CSG, the clipping and the transform-graph examples import it by name.",
    evidence: [
      {
        file: "packages/core/src/brep/kernelClient.ts",
        text: "export class KernelClient",
      },
      {
        file: "packages/core/src/brep/formBounds.ts",
        text: "export function formBounds(",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "KernelClient", exported: false },
      { entry: "@cesium/core", name: "formBounds", exported: false },
      { entry: "@cesium/core/brep", name: "BrepForm", exported: true },
    ],
  },
} satisfies MoveFragment;
