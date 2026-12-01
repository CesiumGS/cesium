import type { MemberFragment } from "../types.ts";

export default {
  transforms: {
    LiveEdge: {
      snapshot: `
        accuracy curvilinear description domain params revision scale
      `,
      command: `
        attach changed setParams
      `,
      callback: `
        forward inverse
      `,
    },
  },
} satisfies MemberFragment;
