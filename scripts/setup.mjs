// One-time setup of a machine for cesium (tools/dyno/README.md, "Setup"):
//  - a check that the pinned 1.x (cesium-1x, installed by `pnpm install` at the
//    repository root) is there: the parity harness and Dyno load it;
//  - the CesiumJS releases the benchmark catalog runs by default, fetched
//    from npm into the store outside the repo (~/.cesium-bench/cesium, or
//    BENCH_CESIUM_DIR; bench/suite/release.mjs), which Dyno's 1.x engines
//    load. The dev server also fetches a missing release on first use;
//  - the Slang toolchain, pinned (scripts/slangTools.mjs): the native slangc
//    for build-time Slang (the spike's ports, scripts/slangShader.mjs) and
//    the WebAssembly build for runtime Slang (CustomShader.fromSlang, Dyno's
//    Slang playground);
//  - the design globe's generated tilesets and exact answers
//    (scripts/designTiles.mjs) into the frames store, after its data and
//    grids;
//  - SMLib in WebAssembly (scripts/smlibTools.mjs): the pinned usd-brep
//    commit and emsdk (about 750 MB), built into their own store, for the
//    b-rep examples and their kernel;
//  - Open CASCADE in WebAssembly (scripts/occtTools.mjs): replicad's build,
//    one pinned npm version checked against its integrity hash, the CSG
//    sample's second kernel (LGPL 2.1, so never bundled);
//  - NIST's public-domain STEP test models (scripts/stepSamples.mjs): four
//    parts from NIST's official zip (about 14 MB to fetch, 0.9 MB kept), each
//    pinned by SHA-256, for the b-rep example's "STEP file" scene;
//  - the sky pack (scripts/setupSky.mjs): NASA's star map layers and the HYG
//    catalog, fetched and built with the default recipe when the local pack is
//    missing or older than its format (about 220 MB). It is for local use
//    only and stays in the sky store outside the repo. A failed fetch is a
//    warning, and `--no-sky` leaves the step out; `npm run sky` still builds
//    one by hand;
//  - NOAA's VDatum tidal surfaces (scripts/tidalData.mjs), only with
//    `--tidal` (about 794 MB for every pinned region, or name regions
//    with `--tidal=<region>,…` or `--tidal <region>,…`, checked before any
//    work): MLLW, MLW, MHW and MHHW relative to
//    NAVD88, as NOAA's zips, pinned by hash and kept as served in the
//    tidal store. They are optional, so a failed fetch is a warning.
// Each derived dataset records the format it was built with, beside what it
// built (scripts/dataFormats.mjs); a store built in an older format is built
// again here, and the code that reads it says "out of date, run npm run setup"
// until then.
// Nothing here is committed: all of it lives outside version control.
// All of it goes under one root, ~/.cesium-bench, or BENCH_STORE when that is
// set (scripts/setupStore.mjs): an empty BENCH_STORE is a fresh machine. A
// store's own variable (BENCH_CESIUM_DIR, FRAMES_DATA_DIR, SKY_DATA_DIR,
// TIDAL_DATA_DIR) moves that store alone.
// A machine also gets its name in benchmark runs (BENCH_MACHINE).
// Usage: npm run setup [-- --frames-span[ =]2000-2050] [--grids[ =]portfolio,tests] [--tidal[[ =]regions]] [--no-sky]
// (`--help` prints the flags and stops.)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { readDevice } from "../bench/suite/devices.mjs";
import { machineAlias } from "../bench/suite/identity.mjs";
import { pinned1x } from "../bench/suite/pinned1x.mjs";
import { ensureRelease, releasesDirectory } from "../bench/suite/release.mjs";
import { ensureFrameData, parseGrids, parseSpan } from "./frameData.mjs";
import { moduleRunner } from "./designTiles/moduleRunner.mjs";
import { ensureSlangc, ensureSlangWasm } from "./slangTools.mjs";
import { ensureSmlib } from "./smlibTools.mjs";
import { ensureOcct } from "./occtTools.mjs";
import { ensureStepSamples } from "./stepSamples.mjs";
import { datasetStatuses } from "./dataStatus.mjs";
import { ensureSkyPack, setupSummary } from "./setupSky.mjs";
import { ensureTidalData, tidalRequested } from "./tidalData.mjs";
import { helpRequested, setupUsage } from "./setupHelp.mjs";

// `--help` answers before setup reads another flag or does anything.
if (helpRequested(process.argv.slice(2))) {
  console.log(setupUsage());
  process.exit(0);
}

// `--frames-span y0-y1` or `--frames-span=y0-y1`, checked before any work.
const spanArg = process.argv.findIndex(
  (a) => a === "--frames-span" || a.startsWith("--frames-span="),
);
const framesSpan = parseSpan(
  spanArg < 0
    ? "2000-2050"
    : process.argv[spanArg]?.includes("=")
      ? process.argv[spanArg].split("=")[1]
      : (process.argv[spanArg + 1] ?? ""),
);

// `--grids a,b` (sets of scripts/gridSets.mjs; `all` is every PROJ-data grid).
const gridsArg = process.argv.findIndex(
  (a) => a === "--grids" || a.startsWith("--grids="),
);
const gridSets = parseGrids(
  gridsArg < 0
    ? "portfolio,tests"
    : process.argv[gridsArg]?.includes("=")
      ? process.argv[gridsArg].split("=")[1]
      : (process.argv[gridsArg + 1] ?? ""),
);

// `--tidal`, `--tidal=a,b` or `--tidal a,b`: a region that isn't pinned
// (or a stray word after the flag) stops setup here, before any work.
tidalRequested(process.argv.slice(2));

const here = dirname(fileURLToPath(import.meta.url));
// This machine's name in benchmark runs: their ids end with it
// (bench/suite/identity.mjs). An enrolled device's alias (`dyno device
// enroll`, bench/suite/devices.mjs); before that, by default the operating
// system and the GPU's vendor, never the host name, or BENCH_MACHINE=<alias>.
const enrolledDevice = readDevice();
console.log(
  enrolledDevice
    ? `benchmark machine: ${enrolledDevice.alias} (enrolled; \`npx @cesium/dyno device show\`)`
    : `benchmark machine: ${machineAlias()} (not enrolled: \`npx @cesium/dyno device enroll --alias <name>\` gives it an identity)`,
);

// The pinned 1.x (cesium-1x, a dev dependency of the workspace root), which
// the parity harness and Dyno's default 1.x engine load: `pnpm install` installs it.
const pinned = pinned1x();
console.log(`1.x: cesium@${pinned.version}, pinned (node_modules/cesium-1x)`);

const catalog = JSON.parse(
  readFileSync(
    join(here, "..", "bench", "suite", "catalog", "public.json"),
    "utf8",
  ),
);
const releases = new Set();
const visit = (value) => {
  if (typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value)) {
    releases.add(value);
  } else if (Array.isArray(value)) {
    value.forEach(visit);
  }
};
visit(catalog.engines?.default);
visit(catalog.engines?.baseline);
console.log(`releases: ${[...releases].join(", ")} → ${releasesDirectory()}`);
for (const version of releases) {
  const release = ensureRelease(version);
  console.log(`  cesium@${release.version}: ready (${release.integrity})`);
}

// The Slang toolchain: slangc (build time) and the WebAssembly build (runtime).
console.log(`slangc: ${await ensureSlangc()}`);
console.log(`slang-wasm: ${await ensureSlangWasm()}`);

// SMLib in WebAssembly.
console.log(`smlib: ${await ensureSmlib()}`);
// Open CASCADE in WebAssembly.
console.log(`occt: ${ensureOcct()}`);
// NIST's STEP test models, for the OCCT scene.
console.log(`step samples: ${await ensureStepSamples()}`);

// The frames data: ephemeris excerpts, leap seconds, Earth orientation, PROJ
// and its grids.
const { directory } = await ensureFrameData({
  span: framesSpan,
  grids: gridSets,
});

// The design globe's tiles and answers, from the frames data and grids above.
// Through Vite's module runner: the generator runs the library's TypeScript,
// some of which Node's type stripping can't load (parameter properties, and a
// CommonJS dependency's named exports).
const runner = await moduleRunner(join(here, ".."));
try {
  const generator = await runner.import(join(here, "designTiles.mjs"));
  const { proj, grids, frames } = await generator.designTilesInputs(directory);
  await generator.ensureDesignTiles(directory, proj, grids, frames);
} finally {
  await runner.close();
}

// The sky pack, last of the downloads: a failed fetch is a warning and
// nothing above is held up by it.
const sky = await ensureSkyPack({ argv: process.argv.slice(2) });

// NOAA's VDatum tidal surfaces: only with `--tidal`, and a failed fetch is a
// warning, like the sky pack's.
const tidal = await ensureTidalData({ argv: process.argv.slice(2) });

// What each store records now: all current, or the sentence that says what to run.
console.log("data formats:");
for (const status of datasetStatuses()) {
  console.log(
    `  ${status.name}: ${status.state === "current" ? `format ${status.found}, current` : status.message}`,
  );
}

console.log(setupSummary(sky));
if (tidal.state === "failed") {
  console.log(tidal.warning);
}
