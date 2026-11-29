import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SceneItem: {
      snapshot: `
        anchor georeference removed tileset
      `,
      mutation: `
        curvilinearAt opacity placement shader show tint viewMask
      `,
      command: `
        remove
      `,
      "cannot-cross": `
        applyCasterMask applyPlaceholder applyViewMask bytes castViews
        destroyed discard drawColor drawsOf holdsBase identity moves place reach
        setSurface shownIn surfaceRank unplace views
      `,
    },
  },
} satisfies MemberFragment;
