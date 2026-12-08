// The Lab's harnesses: the M0 spikes, benchmarks and parity suites, run in
// Playwright's browser, one JSON file per run in bench/results/.
//
//   dyno lab [suite ...]        # suites: `dyno lab --list`; none runs all
//
// The runner serves the pages from its own Vite server with file watching
// and HMR off, so editing code mid-run can't reload the page being measured
// (BENCH_URL=<origin> or --url uses an existing server instead).
// BENCH_PORT=<n> or --port <n> picks its port (5191, or the next free one,
// by default).
// BENCH_COMMIT=<rev> or --commit <rev> (e.g. HEAD) serves that commit from a
// snapshot worktree under .bench/ instead of the working tree, so
// development continues while benchmarks run (see snapshot.mjs). The
// snapshot's workspace packages (`@cesium/*`) are its own, never the
// worktree's (CS-919). Every
// commit's 1.x is the pinned one (cesium-1x, in the repository's
// node_modules): a commit from before CS-611 reads it from
// CESIUM_BUILD_DIR, which this sets.
// The Slang suite needs SLANG_WASM_DIR, as for the dev server.
//
// Chromium flags: WebGPU developer features (unquantized timestamp queries)
// and the high-performance GPU on dual-GPU machines. Results record the
// adapter so numbers from different GPUs are never mixed up.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { arch, platform, release, version as osVersion } from "node:os";
import { basename, dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { prepareDevice, runAlias, runRecords } from "../devices.mjs";
import { conditions, keepAwake } from "../telemetry.mjs";
import {
  checkSeedOrigins,
  headlessDevServer,
  isolateTokenStore,
  markHeadlessServers,
  needsTokenMessage,
  redactDeep,
  runIon,
  secretKinds,
  seedToken,
} from "../headlessToken.mjs";
import { gateOutcome } from "../labGate.mjs";
import { buildRecord } from "../labBuild.mjs";
import {
  DEVICE_LOST,
  PARITY_SUITES,
  rendererClass,
  runVerdicts,
} from "../labVerdict.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** bench/ at the repository's root. */
const bench = join(here, "..", "..");

/**
 * page path → global function that runs it and returns JSON-serializable
 * results. Some pages read their settings from the environment (`env`).
 */
export function labSuites(env = process.env) {
  return {
    precision: ["/spikes/precision.html?bench", "runPrecision"],
    // The reference atmosphere (docs/design/lighting-and-shading.md): GPU path tracer vs CPU integral.
    atmosphere: ["/spikes/atmosphere.html?bench", "runAtmosphere"],
    // 2.0's image-based lighting vs a Monte Carlo reference (docs/design/lighting-and-shading.md).
    ibl: ["/spikes/ibl.html?bench", "runIbl"],
    // Marks onto receivers: the projection buffer, receiver-side loops, volumes
    // and texture space (CS-654, docs/design/surface-projection.md), on
    // synthetic data. SURFACE_INJECT=gpu-error checks that it stops on a GPU error.
    surfaceProjection: [
      `/spikes/surfaceProjection.html?bench${env.SURFACE_INJECT ? `&inject=${encodeURIComponent(env.SURFACE_INJECT)}` : ""}`,
      "runSurfaceProjection",
    ],
    // The real-time atmosphere vs the reference (docs/design/lighting-and-shading.md).
    sky: ["/spikes/sky.html?bench", "runSky"],
    // The observer's chain: stages, and later the sky and glare (sky and observer plan).
    observer: [
      `/spikes/observer.html?bench${env.GROUP ? `&group=${env.GROUP}` : ""}`,
      "runObserver",
    ],
    indirect: ["/spikes/indirect.html?bench", "runIndirect"],
    parity: ["/parity/?bench", "runParity"],
    models: [
      `/parity/models.html?bench${env.MODELS_ONLY ? `&only=${env.MODELS_ONLY}` : ""}`,
      "runModels",
    ],
    "slang-probes": ["/spikes/slang-probes.html?bench", "runSlangProbes"],
    // CS-577: OpenSubdiv in WebAssembly against a TypeScript patch conversion (OPENSUBDIV_WASM_DIR).
    subdivision: ["/spikes/subdivision.html?bench", "runSubdivision"],
    // CS-576: b-rep tiles as NURBS or pre-split Bézier patches, and USD's
    // B-reps read without OpenUSD (needs setup's /occt/, /step-samples/, /smlib/).
    brepStorage: ["/spikes/brepStorage.html?bench", "runBrepStorage"],
    // CS-1743: a pooled texture-reference allocator's cost per sample (one
    // array, arrays behind a switch, an atlas), on synthetic slices.
    texturePool: ["/spikes/texturePool.html?bench", "runTexturePool"],
    // CS-1794: MVT and GeoJSON as decoded tiles read in place, a glb round
    // trip into 2.0's parse, and a TypeScript decoder. Needs
    // spikes/tile-decode/serve.mjs as the server (--url): its store's inputs
    // and reader.
    tileDecode: ["/spikes/tileDecode.html?bench", "runTileDecode"],
    // CS-32: the build-time route's GLSL ES 3.00 (Slang → WGSL → naga) drawn
    // on WebGL 2 beside the same WGSL on WebGPU, and each program's compile
    // cost. Reads spikes/shader-route/generated/ (build.mjs).
    shaderRoute: [
      "/spikes/shader-route/shaderRoute.html?bench",
      "runShaderRoute",
    ],
    // CS-1836: PNG, JPEG and WebP through createImageBitmap and
    // copyExternalImageToTexture, or a WebAssembly decoder and writeTexture.
    // Needs spikes/image-decode/serve.mjs as the server (--url): its store's
    // images and decoders. IMAGE_DECODE_QUICK=1: one repetition, a smoke run.
    imageDecode: [
      `/spikes/imageDecode.html?bench${env.IMAGE_DECODE_QUICK === "1" ? "&quick=1" : ""}`,
      "runImageDecode",
    ],
    "slang-kernels": ["/spikes/slang-kernels.html?bench", "runSlangKernels"],
    // CS-1333: labels by the coverage kernel or a distance-field atlas:
    // quality against a float64 reference, halos' distance, GPU time, memory.
    glyphs: ["/spikes/glyphs.html?bench", "runGlyphs"],
    baseline: ["/bench/baseline.html?bench", "runBaseline"],
    // Content in and out of a live world (needs VITE_ION_TOKEN).
    hitch: ["/bench/hitch.html?bench", "runHitch"],
    // Many instances of one multi-primitive model (docs/design/transforms-and-instancing.md).
    instances: ["/bench/instances.html?bench", "runInstances"],
    // Public Specs tilesets; ION_ASSET=<id> (with VITE_ION_TOKEN in .env.local)
    // runs a private ion asset instead, without the id entering the repo.
    lod: [
      `/parity/lod.html?bench${env.ION_ASSET ? `&asset=${env.ION_ASSET}` : ""}${env.IMODEL ? `&imodel=${env.IMODEL}` : ""}${env.AT ? `&at=${env.AT}` : ""}${env.SCENARIOS ? `&scenarios=${encodeURIComponent(env.SCENARIOS)}` : ""}${env.POLICIES ? `&policies=${env.POLICIES}` : ""}${env.ION_TOKEN === "default" ? "&token=default" : ""}${env.SHADOWS === "1" ? "&shadows=1" : ""}${env.CASTERS === "0" ? "&casters=0" : ""}${env.CACHE_BYTES ? `&cache=${env.CACHE_BYTES}` : ""}${env.CLOSE ? `&close=${env.CLOSE}` : ""}${env.NO_FLIP === "1" ? "&flip=0" : ""}${env.SIZE ? `&size=${env.SIZE}` : ""}${env.SUN ? `&sun=${env.SUN}` : ""}`,
      "runLod",
    ],
    selection: [
      `/parity/selection.html?bench${env.ION_ASSET ? `&asset=${env.ION_ASSET}` : ""}${env.AT ? `&at=${env.AT}` : ""}`,
      "runSelection",
    ],
    // Terrain (Cesium World Terrain, ion asset 1; needs VITE_ION_TOKEN).
    globe: [
      `/parity/globe.html?bench${env.FOG === "0" ? "&fog=0" : ""}`,
      "runGlobe",
    ],
    imagery: ["/parity/imagery.html?bench", "runImagery"],
    // Moment-based OIT against the exact per-pixel lists (work/README.md M4).
    translucency: ["/parity/translucency.html?bench", "runTranslucency"],
    customShader: ["/parity/customShader.html?bench", "runCustomShader"],
    tracks: ["/parity/tracks.html?bench", "runTracks"],
    // Wide lines on the vector path: blended once, a cased stroke, a width (CS-261, V2).
    strokes: ["/parity/strokes.html?bench", "runStrokes"],
    // Ray hits' stable IDs against the pick pass's, on the real shaders (CS-815).
    rayIds: ["/parity/rayIds.html?bench", "runRayIds"],
    // The pick window against the ID target, every draw kind (CS-1919).
    pickWindow: ["/parity/pickWindow.html?bench", "runPickWindow"],
    tracksBench: ["/bench/tracksBench.html?bench", "runTracksBench"],
    shaderCost: ["/bench/shaderCost.html?bench", "runShaderCost"],
    translucencyCost: [
      "/bench/translucencyCost.html?bench",
      "runTranslucencyCost",
    ],
    // What the observer, stars and glare cost, with synthetic stars (no data).
    observerCost: [
      `/bench/observerCost.html?bench${env.COST_RUNS ? `&runs=${env.COST_RUNS}` : ""}${env.COST_SUBMISSION === "direct" ? "&submission=direct" : ""}${env.COST_PACK === "local" ? "&pack=local" : ""}`,
      "runObserverCost",
    ],
    // Clamping heights on OSM Buildings vs 1.x (needs VITE_ION_TOKEN).
    heights: ["/parity/heights.html?bench", "runHeights"],
    tileset: [
      `/parity/tileset.html?bench${env.ION_ASSET ? `&asset=${env.ION_ASSET}` : ""}${env.PICK_PROPERTY ? `&pick=${env.PICK_PROPERTY}` : ""}${env.TILESET_ZOOM ? `&zoom=${env.TILESET_ZOOM}` : ""}${env.TILESET_STYLES ? "&styles" : ""}`,
      "runTileset",
    ],
    // Cesium IR's WGSL emitter: Chrome compiles every test module, and the GPU's
    // answers are read back against the float64 evaluator (CS-51).
    irWgsl: ["/bench/irWgsl.html?bench", "runIrWgsl"],
    // The same programs in WebGL 2: Chrome compiles and links each GLSL ES 3.00
    // kernel, and transform feedback reads the answers back (CS-52).
    irGlsl: ["/bench/irGlsl.html?bench", "runIrGlsl"],
    // Driven through CDP by `allocSuite` below.
    alloc: ["/bench/alloc.html", "allocSetup"],
    // A Viewer under React's StrictMode: one device, each frames-store file
    // fetched once, a clean console (CS-708; needs the frames store).
    strictMode: ["/bench/strictMode.html?bench", "runStrictMode"],
    // Three USD readers over six SimReady samples: size, start time, coverage
    // of CS-802 B's features (CS-900). Needs spikes/usd-readers/serve.mjs as
    // the server (--url): its routes, builds and cross-origin isolation.
    usdReaders: ["/bench/usdReaders.html?bench", "runUsdReaders"],
    // The styling runtime's WebAssembly package: its size, and its start on
    // the content worker to a first job's answer (CS-1324).
    stylingRuntime: ["/bench/stylingRuntime.html?bench", "runStylingRuntime"],
    // cesium-runtime's style tree: each readback case's WGSL kernel on WebGPU,
    // against the CPU's answers (CS-1643).
    runtimeTree: ["/bench/runtimeTree.html?bench", "runRuntimeTree"],
    // A large tileset JSON's decode by the runtime on a content worker,
    // against JSON.parse (CS-1437). Synthetic data from a seed; no token.
    tilesetDecode: ["/bench/tilesetDecode.html?bench", "runTilesetDecode"],
    // cesium-runtime's module (CS-2004): its builds' size, compile and jobs
    // on the page, then the worker pool's cold start and the renderer's
    // memory, driven by `runtimeModuleSuite` below. Synthetic data; no token.
    runtimeModule: ["/bench/runtimeModule.html?bench", "runRuntimeModule"],
    // Style evaluation and label collision on a large scene, per tick: the
    // CPU, the runtime's generated WGSL kernel, and the slots not built yet
    // (CS-1854). Synthetic data from a seed; no token.
    largeScene: ["/bench/largeScene.html?bench", "runLargeScene"],
    // A crossing into cesium-runtime's WebAssembly per call and per batch,
    // against today's @cesium/frames (CS-1880). Needs the bench module built
    // (bench/framesCrossingWasm.ts says how).
    framesCrossing: ["/bench/framesCrossing.html?bench", "runFramesCrossing"],
    // One tick's payload as the runtime's own columns and as Arrow's C Data
    // Interface (CS-1941). Needs the bench module built
    // (bench/arrowCrossing.ts says how).
    arrowCrossing: ["/bench/arrowCrossing.html?bench", "runArrowCrossing"],
  };
}

/** The harnesses' names. */
export const LAB_SUITES = Object.keys(labSuites({}));

/**
 * L1′ on a slow network: references render unthrottled, then the page and
 * its dedicated workers (where tile fetches run; each is its own DevTools
 * target) get 20 Mbit/s, 80 ms latency and no HTTP cache.
 */
async function throttledLod(page) {
  await page.evaluate(() => globalThis.runLodReference());
  // A shared 20 Mbit/s link with 80 ms latency for remote content, applied
  // at the request router (which, unlike CDP network emulation, also sees
  // worker fetches). route.fetch() bypasses the browser cache.
  const latencyMs = 80;
  const bytesPerMs = (20 * 1024 * 1024) / 8 / 1000;
  let linkFreeAt = 0;
  let throttled = 0;
  let failed = 0;
  await page.context().route(
    (url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost",
    async (route) => {
      try {
        const response = await route.fetch();
        const body = await response.body();
        const start = Math.max(performance.now() + latencyMs, linkFreeAt);
        linkFreeAt = start + body.length / bytesPerMs;
        await new Promise((r) =>
          setTimeout(r, Math.max(0, linkFreeAt - performance.now())),
        );
        throttled++;
        await route.fulfill({ response, body });
      } catch (error) {
        // Fetch failed or the page dropped the request: pass it through.
        if (failed++ === 0) {
          console.log(
            `(throttle passthrough: ${error.message.split("\n")[0]}) `,
          );
        }
        await route.continue().catch(() => {});
      }
    },
  );
  const rows = await page.evaluate(() => globalThis.runLod());
  console.log(`(${throttled} throttled requests, ${failed} passed through) `);
  return rows;
}

const ALLOC_FRAMES = 300;

/** Pools a run of `runtimeModuleSuite` measures, each this many times. */
const RUNTIME_POOL_REPEATS = 3;

/**
 * The renderer processes' resident memory, in KiB: the page's and its
 * workers' (a dedicated worker runs in its page's process). Undefined where
 * `ps` can't read it (Windows).
 */
async function rendererKiB(cdp) {
  if (platform() === "win32") {
    return undefined;
  }
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  const pids = processInfo
    .filter((p) => p.type === "renderer")
    .map((p) => String(p.id));
  if (pids.length === 0) {
    return undefined;
  }
  const out = execFileSync("ps", ["-o", "rss=", "-p", pids.join(",")], {
    encoding: "utf8",
  });
  return out
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((n) => n > 0)
    .reduce((sum, n) => sum + n, 0);
}

/**
 * cesium-runtime's module (CS-2004): the page's part (each build's size,
 * compile and jobs), then a new worker pool of one worker and of four, each
 * running three of the runtime's job types on every worker, with the
 * renderer's memory read before the pool starts and after its jobs answer.
 * The pool of four less the pool of one, over three, is one more worker's
 * memory: its own instances and, unless the compiled module is shared, its
 * own compiled code.
 */
async function runtimeModuleSuite(page, browser) {
  const builds = await page.evaluate(() => globalThis.runRuntimeModule());
  const cdp = await browser.newBrowserCDPSession();
  const pools = [];
  for (let repeat = 0; repeat < RUNTIME_POOL_REPEATS; repeat++) {
    for (const size of [1, 4]) {
      await page.evaluate(() => globalThis.gc?.());
      await page.waitForTimeout(500);
      const before = await rendererKiB(cdp);
      const batch = await page.evaluate(
        (n) => globalThis.runtimeModuleWorkersStart(n),
        size,
      );
      await page.evaluate(() => globalThis.gc?.());
      await page.waitForTimeout(500);
      const after = await rendererKiB(cdp);
      await page.evaluate(() => globalThis.runtimeModuleWorkersStop());
      pools.push({
        ...batch,
        repeat,
        rendererGrowthKiB:
          before === undefined || after === undefined ? null : after - before,
      });
    }
  }
  await cdp.detach();
  const middle = (values) => {
    const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
    return sorted.length ? sorted[sorted.length >> 1] : null;
  };
  const growth = (size) =>
    middle(pools.filter((p) => p.workers === size).map((p) => p.rendererGrowthKiB));
  const one = growth(1);
  const four = growth(4);
  return {
    ...builds,
    pools,
    coldBatchMs: {
      one: middle(pools.filter((p) => p.workers === 1).map((p) => p.coldBatchMs)),
      four: middle(pools.filter((p) => p.workers === 4).map((p) => p.coldBatchMs)),
    },
    perWorkerKiB: one === null || four === null ? null : (four - one) / 3,
  };
}

/**
 * Steady-state allocation gate. Profiles allocations with the sampling heap
 * profiler (including objects already garbage-collected) while frames run,
 * at two draw counts, and attributes them to source locations. Engine
 * allocations should not grow with draw count and should trend to zero.
 */
async function allocSuite(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.enable");
  const runs = [];
  for (const draws of [1000, 10000]) {
    const scene = await page.evaluate((n) => globalThis.allocSetup(n), draws);
    await cdp.send("HeapProfiler.collectGarbage");
    await cdp.send("HeapProfiler.startSampling", {
      samplingInterval: 128,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    await page.evaluate((n) => globalThis.allocRun(n), ALLOC_FRAMES);
    const { profile } = await cdp.send("HeapProfiler.stopSampling");
    const sites = new Map();
    const walk = (node) => {
      if (node.selfSize > 0) {
        const { functionName, url, lineNumber } = node.callFrame;
        const file = url
          .replace(/^https?:\/\/[^/]+\//, "")
          .replace(/\?.*$/, "");
        const key = `${functionName || "(anonymous)"} ${file}:${lineNumber + 1}`;
        const site = sites.get(key) ?? { site: key, file, bytes: 0 };
        site.bytes += node.selfSize;
        sites.set(key, site);
      }
      node.children.forEach(walk);
    };
    walk(profile.head);
    const all = [...sites.values()];
    const sum = (list) => list.reduce((n, s) => n + s.bytes, 0);
    const engine = all.filter((s) => /^packages\/[^/]+\/src\//.test(s.file));
    runs.push({
      draws,
      records: scene.records,
      batches: scene.batches,
      frames: ALLOC_FRAMES,
      bytesPerFrame: Math.round(sum(all) / ALLOC_FRAMES),
      engineBytesPerFrame: Math.round(sum(engine) / ALLOC_FRAMES),
      topEngineSites: engine
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 40)
        .map((s) => ({
          site: s.site,
          bytesPerFrame: Math.round(s.bytes / ALLOC_FRAMES),
        })),
    });
  }
  await cdp.detach();
  return runs;
}

/** A suite name the Lab doesn't have: the dispatcher's `usage`. */
export class LabUsage extends Error {}

/** A run the Lab can't do now (no ion token): the dispatcher's `refused`. */
export class LabRefusal extends Error {}

/**
 * Whether a harness needs the person's own ion token, not the evaluation
 * one: the ion parity checks and the hitch benchmark always; lod,
 * selection and tileset with ION_ASSET (lod not with ION_TOKEN=default).
 */
export function labNeedsToken(name, env = process.env) {
  if (["globe", "heights", "imagery", "hitch"].includes(name)) {
    return true;
  }
  if (!env.ION_ASSET) {
    return false;
  }
  return name === "lod"
    ? env.ION_TOKEN !== "default"
    : name === "selection" || name === "tileset";
}

/**
 * Runs the named harnesses (all of them when `names` is empty) and writes
 * one results file. Returns the file, the suites and the console errors
 * the pages logged, and for the gated suites (labGate.mjs) a report each,
 * the lines to print and `exitCode` 1 when a case failed.
 */
export async function main(names = [], { env = process.env } = {}) {
  const suites = labSuites(env);
  if (names.length === 0) {
    names = Object.keys(suites);
  }
  for (const name of names) {
    if (!Object.hasOwn(suites, name)) {
      throw new LabUsage(
        `unknown suite "${name}" (suites: ${Object.keys(suites).join(", ")})`,
      );
    }
  }
  // The device, read before anything runs: an unreadable device file stops
  // the run here (CS-733).
  const prepared = prepareDevice({ env });
  const alias = runAlias({ env });
  // The ion token (headlessToken.mjs): VITE_ION_TOKEN as the dev server
  // sees it, else the one pasted in Dyno and remembered (saved on this
  // machine), else the Keychain (only when a suite needs it); held in
  // memory and seeded into the page. Suites that need one are refused by
  // name without it; a server off this machine (--url) gets it only with
  // --allow-remote-token.
  const needing = names.filter((n) => labNeedsToken(n, env));
  const ion = runIon(join(bench, ".."), { env, needed: needing.length > 0 });
  if (needing.length && !ion.token) {
    const rest = names.filter((n) => !needing.includes(n));
    throw new LabRefusal(
      needsTokenMessage(
        needing,
        rest.length ? `dyno lab ${rest.join(" ")}` : undefined,
      ),
    );
  }
  const allowRemote = env.BENCH_ALLOW_REMOTE_TOKEN === "1";
  if ((ion.token || Object.keys(ion.keys).length) && env.BENCH_URL) {
    try {
      checkSeedOrigins([env.BENCH_URL], {
        allowRemote,
        flag: "--allow-remote-token",
        what: secretKinds(ion.token, ion.keys),
      });
    } catch (error) {
      throw new LabRefusal(error.message);
    }
  }
  // This run's dev servers keep the saved token read-only (ionTokenStore.mjs),
  // and, the token resolved, find none saved: a snapshot at BENCH_COMMIT
  // runs that commit's vite.config.ts, whose store may be an older one.
  markHeadlessServers();
  isolateTokenStore();
  const { chromium } = await import("@playwright/test");
  let BASE = env.BENCH_URL;
  let server;
  let commit;
  // The build that made this run, read before the dev server writes its
  // cache into the tree (CS-983): the commit and whether the tree was dirty.
  let tree = buildRecord({ source: "url" });
  if (!BASE) {
    let root = join(bench, "..");
    let allow;
    if (env.BENCH_COMMIT) {
      const { snapshot } = await import("../../snapshot.mjs");
      const snap = snapshot(env.BENCH_COMMIT, here);
      root = snap.root;
      commit = snap.sha;
      // Its own workspace packages, linked in .bench/<sha>/node_modules;
      // third-party ones from the repository's node_modules (resolved by
      // walking up), with the pinned 1.x in it, unless the snapshot
      // installed its own (snapshot.mjs). Commits from before CS-611 read
      // their 1.x build from CESIUM_BUILD_DIR.
      const { pinned1x } = await import("../pinned1x.mjs");
      env.CESIUM_BUILD_DIR ??= pinned1x().build;
      allow = [snap.repo];
      console.log(`commit ${commit.slice(0, 12)} (${root})`);
    }
    tree = buildRecord(
      env.BENCH_COMMIT
        ? { source: "snapshot", sha: commit }
        : { source: "worktree", root },
    );
    const { createServer } = await import("vite");
    // A headless dev server: its pages read no key but a seeded one
    // (headlessToken.mjs, headlessDevServer).
    server = await headlessDevServer(createServer, {
      root,
      configFile: join(root, "vite.config.ts"),
      // Its own dependency cache inside the served tree.
      cacheDir: join(root, ".vite-bench"),
      server: {
        port: env.BENCH_PORT ? Number(env.BENCH_PORT) : 5191,
        strictPort: Boolean(env.BENCH_PORT),
        hmr: false,
        watch: null,
        ...(allow ? { fs: { allow } } : {}),
      },
      logLevel: "error",
    });
    await server.listen();
    BASE = server.resolvedUrls.local[0].replace(/\/$/, "");
  }

  // The machine and display stay awake for the run (a GPU clocked down
  // mid-run reads as a regression).
  const awake = keepAwake();
  const browserArgs = [
    "--enable-unsafe-webgpu",
    // Lets pages force a major GC to reach a known idle state before timing.
    "--js-flags=--expose-gc",
    "--enable-webgpu-developer-features",
    "--force_high_performance_gpu",
  ];
  const channel = env.BENCH_CHANNEL ?? "msedge";
  const browser = await chromium.launch({
    headless: env.BENCH_HEADED ? false : true,
    // Edge: Chromium with the same WebGPU stack, installed under Program Files.
    // (Playwright's bundled Chromium may be blocked from running on managed PCs.)
    channel,
    args: browserArgs,
  });
  // The device, its configuration and the state before the run (CS-733).
  const records = runRecords({
    environment: {
      os: `${osVersion()} (${platform()} ${release()}, ${arch()})`,
      browser: `${channel} ${browser.version()}`,
      browserMode: env.BENCH_HEADED ? "headed" : "headless",
      browserArgs,
      viewport: "1280×900 CSS px",
      ...conditions(),
    },
    enrolled: prepared.enrolled,
    alias,
    hardware: prepared.hardware,
    servedFrom: alias,
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  // The run's ion token (above), into the page's sessionStorage before its
  // scripts run.
  const redact = ion.redact;
  console.log(ion.note);
  await seedToken(page, ion.token, [BASE], {
    allowRemote,
    keys: ion.keys,
  });
  // What the page logs, hidden of the token and anything shaped like one.
  const errors = [];
  page.on("console", (message) => {
    // Resource failures are reported with their URL by the response handler.
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource")
    ) {
      errors.push(redact(message.text()));
    }
  });
  page.on("pageerror", (error) => errors.push(redact(String(error))));
  // A crashed page is a lost device for the suite running in it (CS-983).
  const state = { crashed: false };
  page.on("crash", () => {
    state.crashed = true;
    errors.push("the page crashed");
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
      errors.push(redact(`HTTP ${response.status()} ${response.url()}`));
    }
  });

  await page.goto(`${BASE}/spikes/precision.html?bench`);
  const environment = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter({
      powerPreference: "high-performance",
    });
    return {
      userAgent: navigator.userAgent,
      adapter: adapter
        ? {
            vendor: adapter.info.vendor,
            architecture: adapter.info.architecture,
            description: adapter.info.description,
          }
        : null,
      timestampQuery: adapter?.features.has("timestamp-query") ?? false,
    };
  });
  console.log(`adapter: ${JSON.stringify(environment.adapter)}`);
  if (!environment.adapter) {
    throw new Error("No WebGPU adapter in this browser.");
  }

  const results = {};
  // Why a parity suite can't be trusted: it threw, or its page lost the GPU
  // device while it ran (CS-983). Its verdict fails with the reason.
  const problems = {};
  for (const name of names) {
    const [path, fn] = suites[name];
    const started = performance.now();
    process.stdout.write(`${name}… `);
    // ALLOC_GLARE=1: the allocation gate with glare on, in every view.
    const query = name === "alloc" && env.ALLOC_GLARE === "1" ? "?glare=1" : "";
    const errorsBefore = errors.length;
    // A crash in an earlier suite's page isn't this suite's.
    state.crashed = false;
    try {
      await page.goto(`${BASE}${path}${query}`);
      await page.waitForFunction(
        (f) => typeof globalThis[f] === "function",
        fn,
        { timeout: 60_000 },
      );
      results[name] = redactDeep(
        name === "alloc"
          ? await allocSuite(page)
          : name === "runtimeModule"
            ? await runtimeModuleSuite(page, browser)
          : name === "lod" && env.THROTTLE
            ? await throttledLod(page)
            : await page.evaluate((f) => globalThis[f](), fn),
        redact,
      );
    } catch (error) {
      // A parity suite that throws fails its verdict and the run goes on;
      // the others stop the run, as before.
      if (!PARITY_SUITES.includes(name)) {
        throw error;
      }
      results[name] = { error: redact(String(error?.message ?? error)) };
      problems[name] = `threw: ${results[name].error.split("\n")[0]}`;
    }
    if (
      PARITY_SUITES.includes(name) &&
      !problems[name] &&
      (state.crashed || errors.slice(errorsBefore).some((e) => DEVICE_LOST.test(e)))
    ) {
      problems[name] = "the GPU device was lost while it ran";
    }
    console.log(`${((performance.now() - started) / 1000).toFixed(1)} s`);
  }
  await browser.close();
  await server?.close();
  awake.release();

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const gpu =
    `${environment.adapter.vendor}-${environment.adapter.architecture}`.replace(
      /[^a-z0-9-]/gi,
      "_",
    );
  const outDir = env.BENCH_LAB_RESULTS ?? join(bench, "results");
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${stamp}-${gpu}.json`);
  // The build that made the run, and each parity suite's verdict against the
  // last accepted run on this renderer class (labVerdict.mjs, CS-983).
  const build = {
    ...tree,
    renderer: {
      vendor: environment.adapter.vendor,
      architecture: environment.adapter.architecture,
      description: environment.adapter.description,
      class: rendererClass(environment.adapter),
    },
  };
  const parity = runVerdicts(results, {
    adapter: environment.adapter,
    dir: outDir,
    problems,
  });
  writeFileSync(
    file,
    redact(
      `${JSON.stringify({ date: new Date().toISOString(), ...(commit ? { commit } : {}), machine: alias, ...records, build, environment, errors, verdicts: parity.verdicts, results }, null, 2)}\n`,
    ),
  );
  console.log(`wrote ${file}`);
  if (errors.length > 0) {
    console.log(`${errors.length} console errors recorded`);
  }
  // A failing case of a gated suite (irWgsl, CS-581) blocks: exit 1, naming it.
  const gate = gateOutcome(results, environment.adapter);
  // A failing parity suite blocks too: exit 1, naming the row and the bound.
  const verdictCount = Object.keys(parity.verdicts).length;
  const exitCode = Math.max(gate.exitCode, parity.exitCode);
  return {
    ...(gate.gates.length || verdictCount
      ? {
          exitCode,
          lines: [...gate.lines, ...parity.lines],
          ...(gate.gates.length ? { gates: gate.gates } : {}),
          ...(verdictCount
            ? {
                verdicts: Object.fromEntries(
                  Object.entries(parity.verdicts).map(([k, v]) => [
                    k,
                    { pass: v.pass, rows: v.rows, failed: v.failed },
                  ]),
                ),
              }
            : {}),
        }
      : {}),
    build,
    file,
    // The results file's name is the run's id until CS-401 records Lab
    // runs in the store; `measure` keeps it in its completion record.
    run_id: basename(file, ".json"),
    result_id: basename(file, ".json"),
    suites: names,
    errors: errors.length,
    ...(commit ? { commit } : {}),
  };
}
