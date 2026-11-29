import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SourceKinds: {
      snapshot: `
        ids
      `,
      command: `
        register
      `,
      query: `
        kind pick
      `,
      "cannot-cross": `
        isEngineKind
      `,
    },
  },
} satisfies MemberFragment;
