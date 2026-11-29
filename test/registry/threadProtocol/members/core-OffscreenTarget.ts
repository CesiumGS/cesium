import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    OffscreenTarget: {
      snapshot: `
        height kind width
      `,
      command: `
        destroy
      `,
      query: `
        read
      `,
      "cannot-cross": `
        acquire texture
      `,
    },
  },
} satisfies MemberFragment;
