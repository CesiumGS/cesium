import type { MemberFragment } from "../types.ts";

// The world's one ID space (CS-1606): what a word the GPU wrote names, and
// the identity of one hit, read at once; a read's hold is a token whose
// `end` the caller runs, so it can't cross.
export default {
  ".": {
    World: {
      "sync-read": `
        identityAt slotOfWord
      `,
      "cannot-cross": `
        holdIds
      `,
    },
  },
} satisfies MemberFragment;
