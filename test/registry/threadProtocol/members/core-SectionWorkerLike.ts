import type { MemberFragment } from "../types.ts";

export default {
  brep: {
    SectionWorkerLike: {
      callback: `
        addEventListener postMessage terminate
      `,
    },
  },
} satisfies MemberFragment;
