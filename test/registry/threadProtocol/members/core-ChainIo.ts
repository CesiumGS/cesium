import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ChainIo: {
      snapshot: `
        depth glare height ids output pixelAngle preExposure source
        sources width
      `,
      "cannot-cross": `
        device passWrites
      `,
    },
  },
} satisfies MemberFragment;
