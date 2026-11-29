import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ModelPool: {
      snapshot: `
        placement slots
      `,
      command: `
        destroy setUniform
      `,
    },
  },
} satisfies MemberFragment;
