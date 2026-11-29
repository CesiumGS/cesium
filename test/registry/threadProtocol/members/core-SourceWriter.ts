import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SourceWriter: {
      callback: `
        commit read
      `,
    },
  },
} satisfies MemberFragment;
