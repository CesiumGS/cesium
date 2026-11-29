import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SectionClient: {
      query: `
        run
      `,
      command: `
        dispose forget
      `,
    },
  },
} satisfies MemberFragment;
