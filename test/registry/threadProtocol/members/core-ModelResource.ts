import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ModelResource: {
      snapshot: `
        axes bytes colorTransfer freed name placementCount released world
      `,
      command: `
        release releaseSourceData
      `,
      handle: `
        place
      `,
      "cannot-cross": `
        host placed retained source template unplaced upload
      `,
    },
  },
} satisfies MemberFragment;
