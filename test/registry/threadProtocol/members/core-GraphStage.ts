import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    GraphStage: {
      snapshot: `
        kind label name shadowGain slot
      `,
      mutation: `
        enabled
      `,
      callback: `
        register
      `,
    },
  },
} satisfies MemberFragment;
