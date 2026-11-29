import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    FrameResolver: {
      "sync-read": `
        accuracy
      `,
      callback: `
        bindAnchor binding motion resolve route routeRevision watch
      `,
    },
  },
} satisfies MemberFragment;
