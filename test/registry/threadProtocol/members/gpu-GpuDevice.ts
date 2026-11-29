import type { MemberFragment } from "../types.ts";

export default {
  gpu: {
    GpuDevice: {
      "cannot-cross": `
        adapter adapterInfo caps destroy device events facts limitsTier
        preferredCanvasFormat static.create
      `,
    },
  },
} satisfies MemberFragment;
