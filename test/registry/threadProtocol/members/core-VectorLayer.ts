import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    VectorLayer: {
      snapshot: `
        parameters
      `,
      command: `
        destroy setParameter
      `,
      query: `
        static.create
      `,
      "sync-read": `
        getParameter
      `,
    },
  },
} satisfies MemberFragment;
