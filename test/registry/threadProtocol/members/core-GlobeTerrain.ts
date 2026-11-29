import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    GlobeTerrain: {
      snapshot: `
        regions
      `,
      handle: `
        addRegion
      `,
      "cannot-cross": `
        entryOf remove setGround setOpacity setPickThrough
      `,
    },
  },
} satisfies MemberFragment;
