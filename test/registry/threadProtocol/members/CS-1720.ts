import type { MemberFragment } from "../types.ts";

// CS-1720's engine members, internal: whether a view went without a feature
// whose kernels compile (a query), and when the later round started (a
// promise property, so a query).
export default {
  ".": {
    Engine: {
      query: `
        kernelsWaiting
        laterRoundStarted
      `,
    },
  },
} satisfies MemberFragment;
