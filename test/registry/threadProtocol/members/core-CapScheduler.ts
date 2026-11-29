import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    CapScheduler: {
      command: `
        add dispose remove tick
      `,
    },
  },
} satisfies MemberFragment;
