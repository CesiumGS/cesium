import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    OrbitController: {
      snapshot: `
        view
      `,
      mutation: `
        camera
      `,
      dom: `
        dispose element ignore
      `,
    },
  },
} satisfies MemberFragment;
