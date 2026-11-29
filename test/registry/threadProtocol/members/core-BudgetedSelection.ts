import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    BudgetedSelection: {
      snapshot: `
        castsShadows expectedLoadSeconds memoryAdjustedScreenSpaceError
        prefetchAfterVisible
      `,
      mutation: `
        casterErrorScale cullWithChildrenBounds dynamicScreenSpaceError
        dynamicScreenSpaceErrorDensity dynamicScreenSpaceErrorFactor
        dynamicScreenSpaceErrorHeightFalloff horizonCulling
        maximumScreenSpaceError mixedLod motionBenefit opportunisticRatio
        prefetchErrorScale skipLevels
      `,
      "sync-read": `
        purpose select selectCasters
      `,
    },
  },
} satisfies MemberFragment;
