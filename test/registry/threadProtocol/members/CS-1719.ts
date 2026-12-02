import type { MemberFragment } from "../types.ts";

// `Engine.pipelinesReady` (CS-1719): a promise property, so a query.
export default {
  ".": {
    Engine: {
      query: `
        pipelinesReady
      `,
    },
  },
} satisfies MemberFragment;
