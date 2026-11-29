import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ContentSource: {
      snapshot: `
        capabilities credits extent kind schema
      `,
      query: `
        ready
      `,
      callback: `
        destroy queries update writer
      `,
    },
  },
} satisfies MemberFragment;
