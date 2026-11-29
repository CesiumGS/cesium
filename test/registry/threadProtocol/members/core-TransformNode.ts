import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    TransformNode: {
      snapshot: `
        depth edge graph name parent revision
      `,
    },
  },
} satisfies MemberFragment;
