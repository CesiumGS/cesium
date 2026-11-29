import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    InspectController: {
      snapshot: `
        dragging target view
      `,
      mutation: `
        frame heading maxRange minRange pitch range
      `,
      command: `
        focus syncFromCamera
      `,
      callback: `
        onChange
      `,
      dom: `
        dispose element ignore
      `,
    },
  },
} satisfies MemberFragment;
