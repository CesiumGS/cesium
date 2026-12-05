import type { MemberFragment } from "../types.ts";

// CS-1645: the stages a lost GPU device turned off, the event that says the
// replacement's render context is ready (CS-1936 B), and whether a post stage
// runs with the loop check lifted.
export default {
  ".": {
    Engine: {
      snapshot: `
        suspended
      `,
      event: `
        onContextRestored
      `,
    },
    PostStage: {
      "cannot-cross": `
        loopCheckLifted
      `,
    },
  },
} satisfies MemberFragment;
