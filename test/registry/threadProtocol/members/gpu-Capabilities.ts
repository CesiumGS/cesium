import type { MemberFragment } from "../types.ts";

export default {
  gpu: {
    Capabilities: {
      snapshot: `
        float32Blendable indirectFirstInstance shaderF16 subgroups
        textureCompression timestampQuery
      `,
    },
  },
} satisfies MemberFragment;
