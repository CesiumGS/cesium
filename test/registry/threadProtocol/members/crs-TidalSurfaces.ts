import type { MemberFragment } from "../types.ts";

export default {
  crs: {
    TidalSurfaces: {
      snapshot: `
        credit regions
      `,
      "sync-read": `
        at sigmaWithin
      `,
    },
  },
} satisfies MemberFragment;
