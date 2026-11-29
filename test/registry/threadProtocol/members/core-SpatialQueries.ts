import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SpatialQueries: {
      query: `
        castRays
      `,
      callback: `
        standing
      `,
    },
  },
} satisfies MemberFragment;
