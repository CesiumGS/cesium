import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    StepwiseSelection: {
      snapshot: `
        memoryAdjustedScreenSpaceError
      `,
      mutation: `
        cullWithChildrenBounds dynamicScreenSpaceError
        dynamicScreenSpaceErrorDensity dynamicScreenSpaceErrorFactor
        dynamicScreenSpaceErrorHeightFalloff maximumScreenSpaceError
      `,
      "sync-read": `
        select
      `,
    },
  },
} satisfies MemberFragment;
