import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P-CS-1674",
    title: "The kernel adapter: how a host plugs in a modeling kernel",
    today:
      "The kernel host takes a modeling kernel as a `KernelAdapter` (`kernelAdapter.ts`) registered by name (`KernelHostOptions.kernels`), and a host's worker entry is `serveKernelHost(self, { kernels })`. SMLib is the engine's own adapter; Open CASCADE is the CSG example's (`examples/occt/`), loaded from the setup store and plugged in through that seam alone. The example reaches past the entry points for the adapter types, `serveKernelHost`, the client's worker types, and the loop and curve helpers (`windLoop`, `CurveUse`, `approximateCubic`, `reverseNurbsCurve`) that turn a kernel's edges into the render form. A request's `kernel` is a registered name, so `KernelName` is a string with \"smlib\" built in; the STEP requests take an optional `kernel`.",
    move: "Export `KernelAdapter`, `LoadedKernel`, `KernelSolid`, `serveKernelHost` and the worker types from the experimental entry point that P7 proposes for the kernel client, with the loop and curve helpers a converter needs (or a `BrepBuilder` method that takes a kernel's loops). Decide whether `KernelName` stays a string, and whether the STEP requests name their kernel or the host picks the first that reads STEP.",
    breaks:
      "Nothing breaks: an addition. The Open CASCADE adapter, the CSG, B-rep first look and transform-graph examples, and the data tests import the types by name once they are exported.",
    evidence: [
      {
        file: "packages/core/src/brep/kernelAdapter.ts",
        text: "export interface KernelAdapter<",
      },
      {
        file: "packages/core/src/brep/kernelHost.ts",
        text: "export function serveKernelHost(",
      },
      {
        file: "examples/occt/adapter.ts",
        text: "export function occtAdapter(",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "KernelAdapter", exported: false },
      { entry: "@cesium/core", name: "serveKernelHost", exported: false },
    ],
  },
} satisfies MoveFragment;
