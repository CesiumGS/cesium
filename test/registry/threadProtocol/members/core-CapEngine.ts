import type { MemberFragment } from "../types.ts";

export default {
  caps: {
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
