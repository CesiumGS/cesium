import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    FetchProvider: {
      query: `
        fetch
      `,
      mutation: `
        static.default
      `,
    },
  },
} satisfies MemberFragment;
