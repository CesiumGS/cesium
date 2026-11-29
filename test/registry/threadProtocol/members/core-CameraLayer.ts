import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    CameraLayer: {
      command: `
        setClock setResolver setRig update
      `,
      "sync-read": `
        clock held resolver rig root
      `,
      "cannot-cross": `
        forget
      `,
    },
  },
} satisfies MemberFragment;
