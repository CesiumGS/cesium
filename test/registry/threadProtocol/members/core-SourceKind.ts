import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SourceKind: {
      snapshot: `
        decoders id renderFeatures
      `,
      callback: `
        accepts open
      `,
    },
  },
} satisfies MemberFragment;
