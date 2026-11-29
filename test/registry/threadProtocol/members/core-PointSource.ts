import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    PointSource: {
      snapshot: `
        anchor capacity frame heights layout mesh origin stride world
      `,
      mutation: `
        count delay
      `,
      command: `
        destroy setProperties update
      `,
      "sync-read": `
        packProperties
      `,
      "cannot-cross": `
        carrier
      `,
    },
  },
} satisfies MemberFragment;
