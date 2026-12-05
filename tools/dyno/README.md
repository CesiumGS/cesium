# Setting up the repository, its data and Dyno

This is the guide to working in this repository: its setup, the data it keeps outside the repository, the dev servers and Dyno, the command line that runs the benchmarks and the Lab. It is not the README of the `cesium` package. That one is for people who install the package, and it says nothing about any of this.

Cesium 2.0 is a clean-slate, WebGPU-only engine. See `CESIUM2_WEBGPU_PLAN.md` at the repo root. Its module notes (frames, measuring, engineering frames, the observer, the builds) are in [docs/modules](../../docs/modules/).

## Setup, once per machine

Nothing here is committed.

```sh
pnpm install                                # at the repo root (pnpm 11.12.0 or later, through corepack)
npm run setup      # checks the pinned 1.x, the CesiumJS releases Dyno and the benchmarks run, the Slang WASM build, SMLib, Open CASCADE, NIST's STEP samples, the sky pack
npm run setup -- --no-sky   # the same, without the sky pack (about 220 MB)
```

`pnpm install` installs the pinned CesiumJS 1.x (`cesium-1x`), which
the parity harness and Dyno's default 1.x engine load; there is no 1.x build
step. `setup` checks that pin, and fetches the catalog's default
CesiumJS releases from npm into `~/.cesium-bench/cesium` (or
`BENCH_CESIUM_DIR`), checked against the registry's integrity hash. The dev
server also fetches a missing release the first time a page asks for it.

**The sky data pack** (local only; builds refuse it): `setup` fetches NASA's
star map layers and the HYG catalog into `~/.cesium-bench/sky` (or
`SKY_DATA_DIR`), about 220 MB, and builds a pack to `packs/default` with the
default recipe, when the local pack is missing or was built in an older format.
A current pack is left alone, and setup says so. It names the sources it
fetched and says the pack is for local use only. `npm run setup -- --no-sky`
leaves the step out. If the fetch fails (no network, a source that moved),
setup prints a warning that names the step and the command to retry
(`npm run sky -- build`), finishes its other steps, and ends by saying it
finished with a warning (its exit code stays 0). The pack's manifest lists its
sources, credits and terms as each page read, with `distributable: false`. The
dev server offers it at `/sky-pack/`; the engine takes it with `setSkyPack`.
`npm run sky -- info` lists what is there.

`setup` also fetches the Slang toolchain, pinned to one release in
`scripts/slangTools.mjs` and checked against the release's SHA-256:

- the native `slangc` for this platform, into `~/.cesium-bench/slang-native`,
  for build-time Slang (`npm run shaders`, the engine's; `npm run slang`, a
  custom shader's stages);
- the WebAssembly build, into `~/.cesium-bench/slang-wasm`, which the dev
  server serves at `/slang-wasm/` for runtime Slang (`CustomShader.fromSlang`,
  Dyno's Slang playground).

`node scripts/slangTools.mjs` fetches just these. `SLANGC` and
`SLANG_WASM_DIR` still point elsewhere if set.

**SMLib in WebAssembly** ([breps-and-geometry-queries.md](../../docs/design/breps-and-geometry-queries.md)). `setup` fetches NVIDIA's usd-brep at
one commit (SMLib and its SM_API) and emsdk at one version (about 750 MB),
both pinned in `scripts/smlibTools.mjs`, into `~/.cesium-bench/smlib` and
`~/.cesium-bench/emsdk`. It builds `smlib.mjs` and `smlib.wasm` there, which
takes a few minutes the first time. What it builds with is committed: the
bindings JavaScript calls, in `scripts/smlib/`. `src/brep/smlib.ts` loads the
build and converts its solids to `BrepForm`; the dev server serves it at
`/smlib/`, and `npm run test:data` tests the conversion against it.
`node scripts/smlibTools.mjs --check` builds it alone, then loads it in Node and
measures size, startup, tessellation and a boolean. `SMLIB_DIR` points at
another build.

**Open CASCADE in WebAssembly** ([breps-and-geometry-queries.md](../../docs/design/breps-and-geometry-queries.md), the CSG sample's second kernel).
`setup` also fetches replicad's OpenCascade.js build (`replicad-opencascadejs`,
one npm version pinned in `scripts/occtTools.mjs` and checked against its
integrity hash, about 20 MB) into `~/.cesium-bench/occt`. Only the
single-threaded build is kept, since the threaded one needs cross-origin
isolation. It is LGPL 2.1, so it is never bundled: the dev server serves it at
`/occt/`, and the examples' adapter (`examples/occt/`, plugged into the kernel
host through `KernelAdapter`) loads it on request and converts its solids to
`BrepForm`. No published package, build or bundle holds a copy (CS-617, the
owner on CS-310, 2026-11-30): `scripts/build/vitePluginOcct.ts` fails a build,
and a packed tarball, that carries its WebAssembly, its glue, a package of it
or a URL that fetches it. A run-time load by name from the page's own origin,
as the examples do, passes.
`node scripts/occtTools.mjs` fetches it alone, and `OCCT_DIR` points at
another copy.

**NIST STEP test models** ([breps-and-geometry-queries.md](../../docs/design/breps-and-geometry-queries.md), the first-look example's "STEP file"
scene). `setup` also fetches four parts of NIST's MBE PMI test models (the
geometry-only STEP AP203 files of FTC-06, FTC-10, FTC-11 and CTC-05, 0.9 MB) from
NIST's official zip on nist.gov (about 14 MB to fetch, `scripts/stepSamples.mjs`
pins its URL and SHA-256, and each kept file's) into
`~/.cesium-bench/step/nist-pmi/<version>`, with a `NOTICE.txt`. The dev server
serves them at `/step-samples/`, and the example imports them with Open CASCADE.
They are a US government work (17 U.S.C. § 105, NIST open license,
https://www.nist.gov/open/license), public domain in the US; NIST asks for
credit, which the scene and `NOTICE.txt` give: "NIST MBE PMI test model",
doi:10.18434/mds2-1452. Without them the scene says setup hasn't been run.
`node scripts/stepSamples.mjs` fetches them alone, and `STEP_SAMPLES_DIR`
points at another folder.

**Frames data** (`src/time`, `src/ephemeris`; `loadFrameData()`). `setup`
also fetches the data the frames layer needs, into `~/.cesium-bench/frames`
(or `FRAMES_DATA_DIR`), from the URLs in `scripts/frameData.mjs`:

- NAIF's `de440s.bsp` (planets) and `moon_pa_de440_200625.bpc` (lunar
  orientation), each checked against a SHA-256 pinned in the script;
- IERS `Leap_Second.dat` (leap seconds), from `hpiers.obspm.fr` (the runtime
  also bundles NAIF's `naif0012.tls` table, `LeapSeconds.builtIn()`, and uses
  the download only when it expires later);
- `EOP-All.csv` (Earth orientation), from CelesTrak;
- the Artemis II trajectory files (the OEM, its SPK and gap-fill SPK, about
  12 MB) and NAIF's DSN station SPK, each checked against a pinned SHA-256
  and stored as they are (manifest role `trajectory`, optional at load).

- PROJ 9.7.1 under `proj/` (manifest role `proj`), from proj.js v0.9.2's
  GitHub release: the WebAssembly build (`proj_capi.mjs`, `proj_capi.wasm`,
  `proj.db`) and the host's native `proj_capi.node`, each tarball checked
  against a pinned SHA-256, plus the GEOID18 grid `us_noaa_g2018u0.tif`
  (NOAA/NGS, public domain, from cdn.proj.org). PROJ and proj.js are MIT;
  `proj.db` carries the EPSG Dataset, credited to IOGP
  (https://epsg.org/terms-of-use.html). `loadProj` (`src/engineering/proj.ts`)
  loads it lazily.
- PROJ-data grids under `grids/` (manifest roles `gridCatalog` and `grid`):
  PROJ-data 1.25.0's catalog, `files.geojson`, and its
  `copyright_and_licenses.csv`, both pinned by SHA-256, and the grids of the
  named sets in `scripts/gridSets.mjs`, each checked against the catalog's
  size and SHA-256. `--grids portfolio,tests` is the default; `--grids
egm2008` adds EGM2008 (80.6 MB), and `--grids all` every grid in the
  catalog (about 0.9 GB). See "Grids" in [docs/modules/engineering-frames.md](../../docs/modules/engineering-frames.md).
- The design globe's tilesets and exact answers under `design-globe-dual/`,
  written by `scripts/designTiles.mjs` from the frames data and grids above
  (about 96 MB). An older `design-globe/` is left where it is, and can be
  deleted. They are regenerated only when an input changes.

NAIF's generic kernels are public, but what the runtime loads are packs,
derived excerpts of them (each pack's manifest names its source file, that
file's SHA-256 and the span). The packs are written on your machine and never
redistributed by this repository. Credit: EOP data is "IERS, via CelesTrak";
leap seconds are "IERS"; the Artemis II files are "NASA JSC FOD Navigation,
via NAIF" and the station SPK "NAIF/JPL". The DSN Now ranges in
`test/fixtures/frames/dsnnow.json` (written by `node scripts/dsnNowFixture.mjs`
from Internet Archive snapshots) are credited "NASA/JPL-Caltech DSN Now, via
the Internet Archive". DSN Now shows one range per spacecraft, the same at
every dish. It agrees with our per-dish light-time ranges within 5.7% and
with no geometry better, so it is only a 30% sanity check here.

`--frames-span y0-y1` sets the excerpted years, both included (default `2000-2050`):
`npm run setup -- --frames-span 2000-2050`.

The dev server serves the store at `/frames-data/`, so restart it after a
first setup. `npm run test:data` runs the tests that
compare against the real store (they need setup to have run). Without a store,
`loadFrameData` rejects with a message saying to run `npm run setup`.

## A sky pack's rule

A pack is never shipped. Builds (`npm run build`, `build:site`,
`handbook`) refuse one that isn't marked `distributable: true` with a clearance,
and the handbook holds no image or file made from one. The Viewer shows a pack's
credits as text and warns once when it isn't cleared. `setSkyPack` takes a pack,
`npm run sky` builds one locally.

## Working in the repository

```sh
pnpm install --frozen-lockfile              # at the repo root: installs the pinned 1.x (cesium-1x) the parity harness uses
npm run dev        # dev server at http://127.0.0.1:5190
npm run test       # unit + 1.x parity (L0) tests
npm run typecheck
npm run bench      # the Lab's harnesses (dyno lab); writes bench/results/*.json
npm run build      # every package's dist/ and the browser build, then the packed checks
```

A fresh clone builds and tests with one command: `pnpm install --frozen-lockfile && pnpm run build && pnpm test`.

**dyno**, Dyno's command line (`npx @cesium/dyno`: the private workspace package `tools/dyno`, which
runs `bench/dyno.mjs`; the scoped name means a missing link fails instead of
downloading the unrelated public `dyno` package), runs the benchmark suite (`dyno suite`), the
Lab's harnesses (`dyno lab`), Dyno's and the handbook's servers (`dyno
serve`), measurements a program starts and watches (`dyno measure`), and
reports the machine (`dyno status`) and setup's data (`dyno data status`).
`dyno --help` lists the commands; every one takes `--json`. The old
`bench/suite/cli.mjs` and `bench/run.mjs` still work and say the new command.

The Cesium ion token: paste one in Dyno (ion token, at the foot of the rail;
kept for the session or remembered on the device), and every view, example,
Lab page and benchmark uses it. On the dev server `VITE_ION_TOKEN=<token>` in
`.env.local` at the repository root (gitignored) also works; production builds never
contain it (`bench/suite/ionToken.ts`, and `scripts/vitePluginEnvSecrets.ts`
fails a build that would). With neither, public assets load with CesiumJS's
evaluation token.

Pages on the dev server:

- `/#/viewer` — Dyno's Viewer: one engine at a time (2.0 through
  `widgets/Viewer`, or a 1.x release), with sample glTF models and 3D Tiles,
  ion assets (`?asset=<id>`; the ion token above), iModels and
  a synthetic city; tile selection, globe, split view and overview inset,
  lighting, picking and the inspector
- `/demo/` — multi-view demo (split, linked overview, second canvas, offscreen)
- `/parity/` — L2 image parity against 1.x (`runParity()` in the console)
- `/parity/models.html` — Khronos sample models, 1.x `Model` vs the 2.0 glTF
  path (`runModels()`)
- `/spikes/precision.html` — camera-relative precision of the prep kernel
- `/spikes/worker.html` — the engine running in a worker on an OffscreenCanvas
- `/spikes/indirect.html` — indirect vs direct draws in render bundles
- `/bench/baseline.html` — 1.x vs 2.0 performance baselines (draw scaling,
  picking, log depth, four views)
- `/bench/alloc.html` — scene for the steady-state allocation gate (the
  runner profiles it with the sampling heap profiler)
- `/parity/tileset.html` — 3D Tiles content (b3dm/glb, feature IDs, batch and
  property tables) vs 1.x `Cesium3DTileset`, including picks
  (`runTileset()`). Private ion assets: with the ion token above, open with `?asset=<id>`
  (`&pick=<property>`, `&zoom=<k>`), or run
  `ION_ASSET=<id> npm run bench -- tileset`
- `/spikes/slang-kernels.html` — each Slang port against the hand-written
  WGSL it replaced (`spikes/slang/reference/`), timed and its outputs
  compared: the Slang migration's performance gate
- `/spikes/slang-probes.html` — each Slang feature the shaders need,
  compiled by `slangc` and validated in WebGPU (re-run per Slang release)

The engine's shaders are Slang (`src/**/*.slang`), compiled to checked-in
WGSL and reflection in `src/shaders/generated/` by `npm run shaders` (with
the `slangc` that `npm run setup` fetched, or `SLANGC=/path/to/slangc`);
`npm run shaders:check` fails if any is out of date. Runtime compilation
(custom shaders' Slang stages) uses the WebAssembly build the dev server
serves once setup has fetched it. `node scripts/dumpMsl.mjs module.wgsl
entry…` prints the Metal source Chrome compiles from a module.

`npm run bench` runs every page above in headless Edge via Playwright with
WebGPU developer features (unquantized GPU timestamps) on the high-performance
GPU. Pass suite names to run a subset (`precision indirect parity models
slang-kernels baseline alloc tileset`); set `BENCH_CHANNEL` to use another installed browser and
`BENCH_HEADED=1` to watch.

## Recording the inspector's numbers

For performance debugging without reading the panel: the dev server can write the inspector's numbers to a CSV, one row per engine tick, for a coding agent to `tail`. Development only; builds contain neither the recorder nor the endpoint.

Start it with `record` in the page's URL (`#/examples/transform-graph?scene=exaggeration&record`) or the Record switch in the inspector. Rows are posted every 500 ms to `/__record` and appended to `~/.cesium-bench/inspector/<start>-<page>.csv` (`INSPECTOR_RECORD_DIR` moves it). `latest.csv` there points at the newest file: `tail -F ~/.cesium-bench/inspector/latest.csv`.

Columns (`widgets/recorderRows.ts`): `kind` (`tick` or `gpu`), `t_ms`, `tick`, `state` (rendering or idle), `why` (what ran the tick, joined by `+`: camera, global, requested, uniforms, tiles, world, pick, wake, animation, continuous, loading), `cpu_ms`, `gpu_ms`, `views`, `drawn`, `known`, `in_flight`, `upload_queue`, `requests`, `bytes_received`, `canceled`, `evicted`, `cache_mb`, `max_sse`, `occ_queries`, `occ_hidden`, `occ_flips`, `passes`, `frame`. GPU times arrive a few ticks late, so each is its own `gpu` row, filed under the tick that drew it, with every pass as `name=ms` in `passes`.

Images: `&frames=every:10` or `&frames=at:120,240` saves the view's final image as `<start>-<page>/frame-<tick>.png` beside the CSV (the row's `frame` is 1); the inspector's "Save the next tick's image" does one on demand.
