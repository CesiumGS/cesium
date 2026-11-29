import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    RequestProxy: {
      callback: `
        getURL headers
      `,
    },
  },
} satisfies MemberFragment;
