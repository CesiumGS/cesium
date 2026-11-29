import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    SceneClock: {
      callback: `
        change paused rate seconds watch
      `,
    },
  },
} satisfies MemberFragment;
