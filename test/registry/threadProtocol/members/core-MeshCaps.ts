import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    MeshCaps: {
      snapshot: `
        changedAt dirty report surfaces
      `,
      command: `
        dispose removeTile setClip setTile
      `,
      "sync-read": `
        rayHit rebuild
      `,
      callback: `
        onChange
      `,
    },
  },
} satisfies MemberFragment;
