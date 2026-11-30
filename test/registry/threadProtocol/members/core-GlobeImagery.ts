import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    GlobeImagery: {
      snapshot: `
        busy fadeSeconds fading heldSlices needed provider role size stats
      `,
      command: `
        credits destroy relocate update
      `,
      "sync-read": `
        hasImagery refines
      `,
      callback: `
        fadeStart
      `,
      "cannot-cross": `
        texture tileRequests
      `,
    },
  },
} satisfies MemberFragment;
