import type { ApiRow } from "../apiMap.ts";

// Tidal datums from NOAA's VDatum surfaces, an optional setup dataset
// (CS-1745). CesiumJS has no vertical datum transformation of its own.
export default [
  {
    group: "frames",
    next: [
      "crs:tidalSurfaces",
      "crs:parseGtx",
      "crs:sampleGtx",
      "crs:TIDAL_VERTICAL_CRS",
    ],
    supporting: [
      "crs:TidalSurfaces",
      "crs:TidalRegionSurfaces",
      "crs:TidalOffset",
      "crs:TidalDatum",
      "crs:GtxGrid",
      "crs:EngineeringFrameTidal",
    ],
    status: "new",
    note: "An engineering frame on MLLW, MLW, MHW or MHHW (EPSG:5866 to 5869) reads NOAA's VDatum surfaces when its definition has `tidalSurfaces`: PROJ takes the CRS to NAVD88 height, and the surfaces take NAVD88 to the datum. Setup fetches the surfaces from NOAA only with `--tidal`. The frame's accuracy is PROJ's and NOAA's published uncertainty together; without the surfaces the datum is unavailable.",
  },
] satisfies readonly ApiRow[];
