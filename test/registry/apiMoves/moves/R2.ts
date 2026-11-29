import type { MoveFragment } from "../types.ts";

export default {
  list: "LEFT_FOR_THE_REVIEW",
  move: {
    id: "R2",
    title: "`GpuDevice` and `World` in the public surface",
    today:
      "`World` is public from the main entry and used throughout the examples. `GpuDevice` is named only by tests, scripts and spikes. The engine-profiles plan (CS-28) takes the GPU layer out of the main entry into its own entry, `@cesium/next/gpu` (`GpuDevice`, `Capabilities`, `LimitsTier`), for hosts that share a device; the main entry names no GPU type.",
    move: "Keep `World` in the main entry and `GpuDevice` public through the GPU entry, as that plan has it; mark `GpuDevice` experimental until the façade (worker) plan settles what crosses. Nothing to move beyond CS-28.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "packages/core/src/gpu/GpuDevice.ts",
        text: "export class GpuDevice",
      },
    ],
    surface: [
      { entry: "public:@cesium/core", name: "GpuDevice", exported: true },
      { entry: "@cesium/core", name: "World", exported: true },
    ],
  },
} satisfies MoveFragment;
