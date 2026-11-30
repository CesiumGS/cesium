import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SourceRuntime: {
      snapshot: `
        bufferedSamples budget contents kinds
      `,
      command: `
        addResolver destroy registerKind
      `,
      query: `
        open resolve
      `,
      "cannot-cross": `
        reservesItemKey tick
      `,
    },
  },
} satisfies MemberFragment;
