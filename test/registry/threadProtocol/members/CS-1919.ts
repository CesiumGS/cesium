import type { MemberFragment } from "../types.ts";

// The pick window's splats (CS-1919): drawn into the window's render pass,
// as `drawSplats` is into the opaque pass, so it can't cross.
export default {
  ".": {
    World: {
      "cannot-cross": `
        drawSplatPicks
      `,
    },
  },
} satisfies MemberFragment;
