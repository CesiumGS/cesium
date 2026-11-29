import type { NameFragment } from "../types.ts";

export default {
  crs: {
    engine: `
      ClientSnapService georeferenceTileset pickDesign refiningSnap
      tilesetGeoreference
    `,
  },
} satisfies NameFragment;
