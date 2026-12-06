import type { MemberFragment } from "../types.ts";

// `Engine.decodeTileset` and `Engine.buildTileTree` (CS-1437): the tileset
// loader's own steps, tagged `@internal` (a job on the engine's workers and a
// slice of its apply phase), so engine internals that can't cross.
export default {
  ".": {
    Engine: {
      "cannot-cross": `
        buildTileTree decodeTileset
      `,
    },
  },
} satisfies MemberFragment;
