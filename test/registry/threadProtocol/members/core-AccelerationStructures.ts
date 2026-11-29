import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    AccelerationStructures: {
      callback: `
        drawAdded drawRemoved tilePlaced tileUnloaded
      `,
    },
  },
} satisfies MemberFragment;
