import type { NameFragment } from "../types.ts";

export default {
  measure: {
    local: `
      C DrawnCurve EARTH_ROTATION_RATE GM_EARTH GM_MOON GM_SUN L_C
      drawnDistance measure measureSpan properTimeRate sampleSegment
      surfaceDistance
    `,
  },
} satisfies NameFragment;
