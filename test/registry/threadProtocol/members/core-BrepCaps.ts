import type { MemberFragment } from "../types.ts";

export default {
  caps: {
    BrepCaps: {
      snapshot: `
        capForm changedAt dirty draw report waiting
      `,
      command: `
        dispose setClip
      `,
      "sync-read": `
        rebuild
      `,
      callback: `
        onChange
      `,
    },
  },
} satisfies MemberFragment;
