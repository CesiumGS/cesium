import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    GlobeStepwiseSelection: {
      snapshot: `
        memoryAdjustedScreenSpaceError
      `,
      mutation: `
        fog loadingDescendantLimit maximumScreenSpaceError
        preloadAncestors preloadSiblings
      `,
      "sync-read": `
        purpose select
      `,
      callback: `
        imageryReady
      `,
    },
  },
} satisfies MemberFragment;
