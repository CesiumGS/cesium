import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ContentItem: {
      snapshot: `
        content key removed world
      `,
      mutation: `
        show viewMask
      `,
      command: `
        remove
      `,
      "cannot-cross": `
        identity
      `,
    },
  },
} satisfies MemberFragment;
