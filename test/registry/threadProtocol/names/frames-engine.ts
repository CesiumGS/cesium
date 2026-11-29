import type { NameFragment } from "../types.ts";

export default {
  frames: {
    engine: `
      attachSky createFramesResolver graphOfFrames placementOf
      worldTransformFrame
    `,
  },
} satisfies NameFragment;
