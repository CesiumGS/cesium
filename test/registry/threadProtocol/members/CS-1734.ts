import type { MemberFragment } from "../types.ts";

// Watertight terrain seams (CS-1734, streaming/tileSeams.ts): stitches that
// follow a tile's draw, the vertex stage's exact path, and skirts taken
// away by edge. Engine internals (`@internal`).
export default {
  ".": {
    ContentWorld: {
      "cannot-cross": `
        followDraw setDrawSeamExact setDrawSkirts
      `,
    },
    World: {
      "cannot-cross": `
        followDraw setDrawSeamExact setDrawSkirts
      `,
    },
  },
} satisfies MemberFragment;
