import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    AssetResolver: {
      snapshot: `
        id
      `,
      callback: `
        accepts resolve
      `,
    },
  },
} satisfies MemberFragment;
