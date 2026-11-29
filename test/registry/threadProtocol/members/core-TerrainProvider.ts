import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    TerrainProvider: {
      snapshot: `
        attributions format headers levelZeroError name tilingScheme
      `,
      callback: `
        available fetchTile tileCredits tileUrl
      `,
    },
  },
} satisfies MemberFragment;
