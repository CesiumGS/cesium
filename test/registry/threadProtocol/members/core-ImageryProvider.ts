import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ImageryProvider: {
      snapshot: `
        attributions headers maximumLevel minimumLevel name tileSize
        tilingScheme
      `,
      callback: `
        fetchTile tileCredits tileUrl
      `,
    },
  },
} satisfies MemberFragment;
