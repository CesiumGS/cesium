import type { ReachFragment } from "../types.ts";

export default {
  "examples/brep-first-look/kernels.ts": {
    names: [
      "BooleanOperation",
      "FormBounds",
      "GpuPatches",
      "KernelClient",
      "KernelClientOptions",
      "KernelForm",
      "KernelName",
      "Primitive",
    ],
    move: "P7",
  },
  "examples/brep-first-look/main.ts": {
    names: ["FormBounds", "formBounds"],
    move: "P7",
  },
} satisfies ReachFragment;
