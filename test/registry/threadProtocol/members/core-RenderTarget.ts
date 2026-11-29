import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    RenderTarget: {
      snapshot: `
        height kind width
      `,
      "cannot-cross": `
        acquire texture
      `,
    },
  },
} satisfies MemberFragment;
