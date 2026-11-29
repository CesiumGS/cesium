import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    Credential: {
      snapshot: `
        generation headers query renewable
      `,
      command: `
        rotate
      `,
      query: `
        renew
      `,
      "sync-read": `
        appliesTo static.of
      `,
    },
  },
} satisfies MemberFragment;
