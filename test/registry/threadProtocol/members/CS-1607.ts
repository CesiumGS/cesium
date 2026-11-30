import type { MemberFragment } from "../types.ts";

// The pick query service (CS-1607): the engine's service and a view's own
// pick slot hold the requests' state and the renderer's sink, so neither
// can cross.
export default {
  ".": {
    Engine: {
      "cannot-cross": `
        pickService
      `,
    },
    View: {
      "cannot-cross": `
        pickSlot
      `,
    },
  },
} satisfies MemberFragment;
