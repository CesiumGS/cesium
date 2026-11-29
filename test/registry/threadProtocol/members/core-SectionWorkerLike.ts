import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SectionWorkerLike: {
      callback: `
        addEventListener postMessage terminate
      `,
    },
  },
} satisfies MemberFragment;
