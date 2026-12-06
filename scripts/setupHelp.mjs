// `npm run setup -- --help`: what setup takes, printed before it does anything.
// Setup's flags are read where they are used (frames span and grids below in
// scripts/setup.mjs, the sky pack in scripts/setupSky.mjs, the tidal datums in
// scripts/tidalData.mjs); this lists them.
import { TIDAL_FLAG } from "./tidalData.mjs";

/** Whether setup's arguments ask for the usage text. */
export function helpRequested(argv) {
  return argv.includes("--help") || argv.includes("-h");
}

/** The usage text. */
export function setupUsage() {
  return `Usage: npm run setup [-- <flags>]

Sets this machine up for Cesium 2.0: fetches what the repository needs and
keeps it outside the repository, in ~/.cesium-bench (BENCH_STORE moves it;
BENCH_CESIUM_DIR, FRAMES_DATA_DIR, SKY_DATA_DIR and TIDAL_DATA_DIR each move
one store alone). Run again to bring it up to date; what is current is left
alone.

Flags:
  --frames-span <y0>-<y1>  Years of ephemeris and Earth orientation to build
                           (default 2000-2050).
  --grids <a,b>            PROJ-data grid sets to fetch: portfolio, tests,
                           egm2008, all (default portfolio,tests).
  --no-sky                 Leave the sky pack out.
  ${TIDAL_FLAG}[=<regions>]      Also fetch NOAA's VDatum tidal surfaces, which
                           frames on MLLW, MLW, MHW and MHHW need (off by
                           default). Every pinned region is about 794 MB;
                           name regions, comma separated, to fetch fewer
                           (--tidal=<regions> or --tidal <regions>;
                           scripts/tidalRegions.mjs lists them, and a name
                           not there stops setup before any work). They go
                           to ~/.cesium-bench/tidal, or TIDAL_DATA_DIR.
  -h, --help               Print this and stop.
`;
}
