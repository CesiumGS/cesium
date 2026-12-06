import type { NameFragment } from "../types.ts";

// NOAA's tidal datums (CS-1745): the surfaces are plain numbers and grids
// read on the calling thread. `TidalSurfaces` holds methods the frame calls,
// so it is `engine`.
export default {
  crs: {
    type: `
      EngineeringFrameTidal GtxGrid TidalDatum TidalOffset
      TidalRegionSurfaces
    `,
    local: `
      TIDAL_VERTICAL_CRS parseGtx sampleGtx tidalSurfaces
    `,
    engine: `
      TidalSurfaces
    `,
  },
} satisfies NameFragment;
