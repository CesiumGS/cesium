import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    CapEngine: {
      command: `
        wake
      `,
      event: `
        onAfterTick
      `,
    },
  },
} satisfies MemberFragment;
