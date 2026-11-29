import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    PostStage: {
      snapshot: `
        error kind label name reads shadowGain slot
      `,
      mutation: `
        enabled
      `,
      command: `
        setUniform
      `,
      callback: `
        perView
      `,
      "cannot-cross": `
        fail passes textures uniformData uniformLayout uniformVersion
        unwatch watch writeUniform
      `,
    },
  },
} satisfies MemberFragment;
