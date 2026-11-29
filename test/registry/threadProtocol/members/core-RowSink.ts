import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    RowSink: {
      callback: `
        put remove
      `,
    },
  },
} satisfies MemberFragment;
