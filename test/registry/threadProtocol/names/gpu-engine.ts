import type { NameFragment } from "../types.ts";

export default {
  gpu: {
    engine: `
      Capabilities GpuDevice gpuOf
    `,
  },
} satisfies NameFragment;
