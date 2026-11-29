import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    TerrainRayTarget: {
      snapshot: `
        ellipsoid maximumHeight
      `,
      callback: `
        clipped patchAt
      `,
    },
  },
} satisfies MemberFragment;
