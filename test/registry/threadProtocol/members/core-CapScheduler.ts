import type { MemberFragment } from "../types.ts";

export default {
  caps: {
    CapScheduler: {
      command: `
        add dispose remove tick
      `,
    },
  },
} satisfies MemberFragment;
