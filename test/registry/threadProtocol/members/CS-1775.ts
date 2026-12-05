import type { MemberFragment } from "../types.ts";

// CS-1775: on-demand rendering's dirty flags. A view's revision is read like
// its other state; `revise()` and the engine's sky inputs are the renderer's.
export default {
  ".": {
    Engine: {
      "cannot-cross": `
        skyInputs
      `,
    },
    View: {
      snapshot: `
        revision
      `,
      "cannot-cross": `
        revise
      `,
    },
  },
} satisfies MemberFragment;
