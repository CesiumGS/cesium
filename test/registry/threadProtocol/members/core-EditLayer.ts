import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    EditLayer: {
      snapshot: `
        revision size
      `,
      command: `
        clear clearAll hide insert replace
      `,
      "sync-read": `
        addressOf entries get keyOf showsBase
      `,
      event: `
        onChange
      `,
    },
  },
} satisfies MemberFragment;
