import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    CanvasTarget: {
      snapshot: `
        kind
      `,
      dom: `
        canvas destroy fixedPixelRatio height pixelRatio watch webgl2 width
      `,
      "cannot-cross": `
        acquire texture
      `,
    },
  },
} satisfies MemberFragment;
