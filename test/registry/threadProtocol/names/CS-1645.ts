import type { NameFragment } from "../types.ts";

// What a lost GPU device turned off, and why (`Engine.suspended`, CS-1645).
export default {
  ".": {
    type: `
      SuspendedStage
    `,
  },
} satisfies NameFragment;
