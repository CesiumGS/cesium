import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SourceContent: {
      snapshot: `
        capabilities destroyed id items kind source world
      `,
      command: `
        destroy setLabels
      `,
      query: `
        ready
      `,
      "sync-read": `
        credits feature featureId features keyOf resolve
      `,
      mutation: `
        edits
      `,
      "cannot-cross": `
        addItem addModelDraw asset attach baseFeature contentSource drawCount drawSink
        hasBase label noteInvalidated onDestroy placedDraws refreshDraws
        resolveOps restoreInvalidated rows shown showsBase takeInvalidated
        viewMask
      `,
    },
  },
} satisfies MemberFragment;
