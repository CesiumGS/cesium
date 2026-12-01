import type { MemberFragment } from "../types.ts";

export default {
  brep: {
    SectionClient: {
      query: `
        run
      `,
      command: `
        dispose forget
      `,
    },
  },
} satisfies MemberFragment;
