import type { MemberFragment } from "../types.ts";

export default {
  crs: {
    ClientSnapService: {
      snapshot: `
        tilesets
      `,
      query: `
        snap
      `,
      "cannot-cross": `
        hides
      `,
    },
  },
} satisfies MemberFragment;
