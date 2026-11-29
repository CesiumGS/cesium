import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    BudgetClient: {
      snapshot: `
        resident
      `,
      callback: `
        release settle want
      `,
    },
  },
} satisfies MemberFragment;
