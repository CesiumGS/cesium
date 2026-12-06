import type { MemberFragment } from "../types.ts";

// CS-1511: containment. Engine, World and View dispose their children; the
// containers, slots, owner tokens and view slots are engine internals.
export default {
  ".": {
    Engine: {
      command: `
        dispose
      `,
      "cannot-cross": `
        container emptyWorld slots token
      `,
    },
    World: {
      command: `
        dispose
      `,
      "cannot-cross": `
        clearViewBit container contentItems owner slots takeOut
      `,
    },
    View: {
      snapshot: `
        disposed
      `,
      command: `
        dispose
      `,
      "cannot-cross": `
        container emptyWorld owner reportEnd shownWorld showsWorld slots
        takeOut viewSlot
      `,
    },
    ViewLink: {
      snapshot: `
        disposed
      `,
      "cannot-cross": `
        takeOut
      `,
    },
    QueryHost: {
      callback: `
        contain ended idle worldOf
      `,
    },
    SpatialQueries: {
      "cannot-cross": `
        sweep
      `,
    },
  },
} satisfies MemberFragment;
