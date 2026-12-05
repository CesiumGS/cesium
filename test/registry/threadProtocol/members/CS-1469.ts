import type { MemberFragment } from "../types.ts";

// Every asynchronous call settles (CS-1469): a view's `readHdr`s are held
// in its own registry of pending operations, whose settlers can't cross;
// the engine's destroy ends a tileset's (and a globe's) ray queries, an
// engine-side step.
export default {
  ".": {
    Globe: {
      "cannot-cross": `
        endQueries
      `,
    },
    Tileset3D: {
      "cannot-cross": `
        endQueries
      `,
    },
    View: {
      "cannot-cross": `
        hdrReads
      `,
    },
  },
} satisfies MemberFragment;
