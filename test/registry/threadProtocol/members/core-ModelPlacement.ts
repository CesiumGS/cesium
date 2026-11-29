import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ModelPlacement: {
      snapshot: `
        bounds clamp draws geometry instanceCount lights model removed
        transform
      `,
      command: `
        remove setInstance setShader setTransform setVisible
      `,
      "cannot-cross": `
        anchor instanceFrames
      `,
    },
  },
} satisfies MemberFragment;
