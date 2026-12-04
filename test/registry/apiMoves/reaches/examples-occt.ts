import type { ReachFragment } from "../types.ts";

// The Open CASCADE adapter in the examples (CS-1674): a host's own kernel,
// plugged into the engine's kernel host. What it reaches is what a host
// building such an adapter needs.
export default {
  "examples/occt/adapter.ts": { names: ["KernelAdapter"], move: "P-CS-1674" },
  "examples/occt/client.ts": {
    names: ["KernelClientOptions", "KernelWorkerLike"],
    move: "P-CS-1674",
  },
  "examples/occt/kernelWorker.ts": {
    names: ["KernelWorkerScope", "serveKernelHost"],
    move: "P-CS-1674",
  },
  "examples/occt/occt.ts": {
    names: [
      "CurveUse",
      "Placement",
      "approximateCubic",
      "reverseNurbsCurve",
      "windLoop",
    ],
    move: "P-CS-1674",
  },
} satisfies ReachFragment;
