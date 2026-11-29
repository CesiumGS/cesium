import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ViewLink: {
      snapshot: `
        options source target
      `,
      command: `
        dispose evaluate
      `,
    },
  },
} satisfies MemberFragment;
