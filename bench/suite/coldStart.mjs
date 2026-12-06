// Cold start of a Dyno page (CS-706): the time from navigation to the
// first drawn frame in a browser with nothing cached, measured as a Dyno
// run and stored with the others (BENCH_RESULTS).
//
//   dyno suite coldstart
//        [--url http://127.0.0.1:4101 | --roots <dir>,<dir>] [--port <n>]
//        [--https] [--interleave]
//        [--route /viewer] [--reps 5] [--board with,without]
//        [--env-file <path>] [--budget ms] [--profile] [--quiet 25]
//        [--note "…"] [--tag a,b]
//
// Each repetition launches its own browser with a new, empty profile: no
// HTTP cache, no compiled-code cache and no GPU pipeline cache, as a cold
// browser has. The dev server is warm, as the owner's long-running one is:
// one load before the repetitions compiles the modules, and its numbers are
// discarded. The page is hooked before any of its scripts run, so the
// phases are read from the browser itself at any commit, without help from
// the code measured. The first frame waits on these, one after another:
//
// - modules: the last module the page asked for before engine start,
//   answered (Vite serves each source file as its own request);
// - device: WebGPU's adapter asked for, then the device;
// - engine setup: the engine, its Viewer and the page's host made (Dyno's
//   viewer page sets `dynoViewer` then);
// - content: the viewer's content (the default sample glTF) answered;
// - first frame: the first canvas texture drawn and submitted, then the
//   next animation frame, when the browser presents it.
//
// The reference data (the frames store's files, `/frames-data/`) loads
// beside them: the sky runs on analytic stand-ins until it is in. It is
// recorded as a span of its own, first request to last answer.
//
// "board": with, as main has it (the Work board's request runs while the
// page loads); without, by refusing `/work-api/` requests in the browser
// (Chromium's blocked URLs, which hold no other request).
//
// Without `--url` (a server already running), the command serves this tree
// with its own Vite on `--port`, or on the first free port from 5200 to 5299
// when `--port` isn't given, as `dyno serve` picks one (CS-772; it says the
// port it chose); `--roots` serves each directory given (a
// worktree's root, or its packages/next before CS-835) instead, one at a
// time, for other commits.
// `--https` serves them over TLS (DEV_HTTPS), so the browser speaks HTTP/2.
// `--interleave` serves each tree in turn within every repetition (a fresh
// server warmed by one load each time), so bursts of other work on the
// machine fall on every tree alike; without it, each tree's repetitions run
// together.
// `--env-file` passes that file's VITE_ variables to those servers through
// the environment, so a development ion token reaches them without being
// copied; nothing of it is printed or stored.
//
// Each load first waits, a minute at most, for the machine's CPU to be under
// `--quiet` percent (default 25) over a second: other work on the machine
// slows the dev server's answers and the page's parsing alike. Runs record
// the CPU they started at, and a load that never got quiet is a warning.
//
// `--profile` adds the main thread's time to the first frame by category
// (`cpuCategory`), from V8's sampling profiler: what the time between the
// phases' requests went to. The profiler has a cost of its own.
//
// `--budget` (default: COLD_START_BUDGET_MS) is the regression
// check: the command exits 1 when a configuration's median first frame
// without the board is over it.
//
// `--first-pixel` (CS-1702, firstPixel.mjs) measures instead the time to the
// first presented frame with content in it, for the routes given (default:
// New York City buildings and the default sample), split by stage, in the
// dev server and a production build (`--served dev,build`), each load cold
// (a new, empty profile) and warm (the same browser, loaded again), with
// `--reps` repetitions (default 3). `--browser <channel>` names the browser
// (default: BENCH_CHANNEL or msedge; `chrome` for Chrome); `--no-warm` skips
// the warm loads. It has no budget.
import { execFileSync, spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { busyMachineText, isBusyMachine } from "./busyMachine.mjs";
import { cpuSplit } from "./telemetry.mjs";
import { PORTS, freePort, portFree } from "./commands/serve.mjs";
import {
  mainCheckoutRoot,
  redactor,
  runIon,
  seedToken,
} from "./headlessToken.mjs";
import { BUILD_SECRET_NAMES } from "../../scripts/buildSecretNames.ts";
import {
  FRAME_DATA,
  ION_ENDPOINT,
  MODULE,
  analyzeFirstPixel,
  firstPixelHooks,
  routeAsset,
} from "./firstPixel.mjs";

/**
 * The goal, ms from navigation to the first drawn frame: the owner's "used
 * to be less than 500 ms" (2026-11-19, CS-706), which Dyno's viewer met on
 * 2026-11-01 (491 to 509 ms, medians, on the owner's Mac).
 */
export const COLD_START_GOAL_MS = 500;

/**
 * The regression check's budget, ms (median of the repetitions without the
 * Work board): where CS-706 left the viewer on the owner's Mac, 1,164 and
 * 1,258 ms in two quiet runs, plus about a tenth for the level that moves
 * between sessions. It holds that level until the larger causes (the
 * engine's startup compiles, the dev server's module count) are taken on,
 * and should come down toward the goal as they are. Measured on another
 * machine, pass --budget for that machine.
 */
export const COLD_START_BUDGET_MS = 1400;

/** Metrics a cold-start run records, with labels and units for reports. */
export const COLD_START_METRICS = [
  ["firstFrameMs", "first drawn frame", "ms"],
  ["modulesMs", "modules loaded", "ms"],
  ["adapterMs", "engine start asked for", "ms"],
  ["deviceMs", "WebGPU device ready", "ms"],
  ["engineMs", "engine and viewer host made", "ms"],
  ["contentMs", "content answered", "ms"],
  ["frameDataMs", "reference data answered", "ms"],
  ["moduleRequests", "module requests", ""],
  ["requests", "requests", ""],
  ["duplicateFetches", "requests for a URL already asked for", ""],
  ["devices", "WebGPU devices created", ""],
  ["shaderModules", "shader modules made before the first frame", ""],
  ["pipelines", "pipelines made before the first frame", ""],
];

/** The viewer's content (its default: a sample glTF from the 1.x specs). */
const CONTENT = /\/specs-data\//;
/** The Work board's read (CS-704's). */
const WORK = /\/work-api\//;

/**
 * Hooks installed before the page's own scripts: marks on the page's clock
 * (milliseconds since navigation began) for engine start and the first
 * frame.
 * Runs in the page; plain JavaScript only.
 */
export function pageHooks() {
  const state = {
    marks: {},
    devices: 0,
    canvas: false,
    shaderModules: 0,
    pipelines: 0,
  };
  Object.defineProperty(window, "__coldStart", { value: state });
  const mark = (key) => {
    if (!(key in state.marks)) {
      state.marks[key] = performance.now();
    }
  };
  // The viewer page's host made: Dyno hands it to the console as
  // `dynoViewer` in development (Viewer.tsx), at every commit measured.
  let host;
  Object.defineProperty(window, "dynoViewer", {
    configurable: true,
    get: () => host,
    set: (value) => {
      mark("host");
      host = value;
    },
  });
  const gpu = navigator.gpu;
  if (gpu) {
    const requestAdapter = gpu.requestAdapter.bind(gpu);
    gpu.requestAdapter = async (...args) => {
      mark("adapter");
      return requestAdapter(...args);
    };
  }
  const adapter = window.GPUAdapter?.prototype;
  if (adapter) {
    const requestDevice = adapter.requestDevice;
    adapter.requestDevice = async function (...args) {
      state.devices++;
      const device = await requestDevice.apply(this, args);
      mark("device");
      return device;
    };
  }
  // Shader modules and pipelines made before the first frame: what a
  // second engine compiles again.
  const device = window.GPUDevice?.prototype;
  if (device) {
    const count = (name, key) => {
      const original = device[name];
      if (original) {
        device[name] = function (...args) {
          if (!("firstFrame" in state.marks)) {
            state[key]++;
          }
          return original.apply(this, args);
        };
      }
    };
    count("createShaderModule", "shaderModules");
    for (const name of [
      "createRenderPipeline",
      "createRenderPipelineAsync",
      "createComputePipeline",
      "createComputePipelineAsync",
    ]) {
      count(name, "pipelines");
    }
  }
  const context = window.GPUCanvasContext?.prototype;
  if (context) {
    const getCurrentTexture = context.getCurrentTexture;
    context.getCurrentTexture = function (...args) {
      mark("canvas");
      state.canvas = true;
      return getCurrentTexture.apply(this, args);
    };
  }
  const queue = window.GPUQueue?.prototype;
  if (queue) {
    const submit = queue.submit;
    queue.submit = function (...args) {
      const out = submit.apply(this, args);
      if (state.canvas && !("submit" in state.marks)) {
        mark("submit");
        requestAnimationFrame(() => mark("firstFrame"));
      }
      return out;
    };
  }
}

const round = (x) => (x === undefined ? undefined : Math.round(x));
const maxOf = (list) => (list.length ? Math.max(...list) : undefined);
const minOf = (list) => (list.length ? Math.min(...list) : undefined);

/**
 * One repetition's metrics and phases from the page's marks and its
 * requests, its workers' too (`name`, `startTime`, `responseEnd`, all
 * milliseconds since navigation began). Pure, so tests can feed it.
 */
export function analyzeColdStart({
  marks,
  resources,
  devices,
  shaderModules,
  pipelines,
}) {
  const adapter = marks.adapter;
  const page = resources.filter((r) => !WORK.test(r.name));
  const modules = page.filter(
    (r) =>
      MODULE.test(r.name) && (adapter === undefined || r.startTime < adapter),
  );
  const frameData = page.filter((r) => FRAME_DATA.test(r.name));
  // Data asked for again before the first frame (modules and WebAssembly
  // are asked for once per worker, which is expected).
  const seen = new Map();
  const before = marks.firstFrame ?? Infinity;
  for (const r of page.filter(
    (x) =>
      x.startTime < before &&
      !MODULE.test(x.name) &&
      !/\.wasm(\?|$)/.test(x.name),
  )) {
    seen.set(r.name, (seen.get(r.name) ?? 0) + 1);
  }
  const duplicates = [...seen].filter(([, n]) => n > 1);
  const content = page.filter((r) => CONTENT.test(r.name));
  const metrics = {
    firstFrameMs: round(marks.firstFrame),
    modulesMs: round(maxOf(modules.map((r) => r.responseEnd))),
    adapterMs: round(adapter),
    deviceMs: round(marks.device),
    engineMs: round(marks.host),
    contentMs: round(maxOf(content.map((r) => r.responseEnd))),
    frameDataMs: round(maxOf(frameData.map((r) => r.responseEnd))),
    moduleRequests: modules.length,
    requests: page.length,
    duplicateFetches: duplicates.reduce((sum, [, n]) => sum + n - 1, 0),
    devices,
    shaderModules,
    pipelines,
  };
  // The phases the first frame waits on, end to end: each starts where the
  // one before ended. The reference data is not one of them (the sky runs
  // on its analytic stand-ins until the data is in), so it is a span of its
  // own beside them, which competes with them for the network and the CPU.
  const edges = [
    ["modules", metrics.modulesMs],
    ["device", metrics.deviceMs],
    ["engine setup", metrics.engineMs],
    ["content", metrics.contentMs],
    ["first frame", metrics.firstFrameMs],
  ];
  const phases = [];
  let from = 0;
  for (const [name, end] of edges) {
    if (end === undefined) {
      continue;
    }
    const to = Math.max(from, end);
    phases.push({ name, from, to, ms: to - from });
    from = to;
  }
  return {
    metrics,
    phases,
    frameData: frameData.length
      ? {
          from: round(minOf(frameData.map((r) => r.startTime))),
          to: metrics.frameDataMs,
        }
      : undefined,
    frameDataRequests: frameData.map((r) => ({
      path: new URL(r.name).pathname,
      startMs: round(r.startTime),
      endMs: round(r.responseEnd),
    })),
    duplicates: duplicates.map(([name, n]) => ({
      path: new URL(name).pathname,
      count: n,
    })),
    firstModuleMs: round(minOf(modules.map((r) => r.startTime))),
  };
}

/**
 * A request as stored: the path on the served origin, the host elsewhere;
 * a query only when it can't hold a token or key.
 */
function requestLabel(name, base) {
  const url = new URL(name);
  if (url.origin !== new URL(base).origin) {
    return url.host;
  }
  return (
    url.pathname + (/token|key|signature/i.test(url.search) ? "" : url.search)
  );
}

/** Main-thread time categories, in the order reports list them. */
export const CPU_CATEGORIES = [
  "ui",
  "compile",
  "engine",
  "reference data",
  "widgets",
  "dyno",
  "gc",
  "other",
  "idle",
];

/**
 * The category of one profile sample's stack (innermost frame first, each
 * `{ functionName, url }`): what the main thread was busy with.
 *
 * - ui: React and the UI libraries (StrataKit, MUI, Emotion), development
 *   builds as the dev server serves them;
 * - compile: V8's and the browser's own work outside script ("(program)":
 *   parsing and compiling modules, WGSL, style and layout);
 * - reference data: parsing the frames store's files;
 * - engine, widgets, dyno: the code under src/, widgets/ and bench/.
 */
export function cpuCategory(stack) {
  const leaf = stack[0]?.functionName;
  if (leaf === "(idle)") {
    return "idle";
  }
  if (leaf === "(program)") {
    return "compile";
  }
  if (leaf === "(garbage collector)") {
    return "gc";
  }
  let ui = false;
  for (const { url } of stack) {
    if (/\/src\/(frames|ephemeris)\/|\/src\/time\/eop\./.test(url)) {
      return "reference data";
    }
    if (/\/src\//.test(url)) {
      return "engine";
    }
    if (/\/widgets\//.test(url)) {
      return "widgets";
    }
    if (/\/bench\//.test(url)) {
      return "dyno";
    }
    if (
      /\/\.vite\/deps\/(react|@mui|@stratakit|@emotion|@tanstack|useMediaQuery|portal)/.test(
        url,
      )
    ) {
      ui = true;
    }
  }
  return ui ? "ui" : "other";
}

/**
 * Main-thread milliseconds by category (`cpuCategory`) from a V8 CPU profile
 * (CDP `Profiler.stop`), from `startUs` (the profile's clock) to `endMs`
 * after it.
 */
export function cpuByCategory(profile, startUs, endMs) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) {
    for (const child of n.children ?? []) {
      parent.set(child, n.id);
    }
  }
  const categoryOf = new Map();
  const category = (id) => {
    if (!categoryOf.has(id)) {
      const stack = [];
      for (let at = id; at !== undefined; at = parent.get(at)) {
        stack.push(nodes.get(at).callFrame);
      }
      categoryOf.set(id, cpuCategory(stack));
    }
    return categoryOf.get(id);
  };
  const out = Object.fromEntries(CPU_CATEGORIES.map((c) => [c, 0]));
  let t = profile.startTime;
  for (let i = 0; i < profile.samples.length; i++) {
    t += profile.timeDeltas[i];
    const ms = (t - startUs) / 1000;
    if (ms < 0 || ms > endMs) {
      continue;
    }
    out[category(profile.samples[i])] +=
      (profile.timeDeltas[i + 1] ?? 0) / 1000;
  }
  return Object.fromEntries(
    Object.entries(out).map(([k, v]) => [k, Math.round(v)]),
  );
}

/**
 * What a first-pixel load waits for (in the page): content in the world (the
 * viewer's mark `dyno:first-content`) and a GPU submit at or after it, with
 * the animation frame that follows (`firstPixelHooks`).
 */
function contentPresented() {
  const s = window.__coldStart;
  const m = performance.getEntriesByName("dyno:first-content")[0];
  return Boolean(
    s?.frames && m && s.frames.some(([submitted]) => submitted >= m.startTime),
  );
}

/**
 * What the dev server's viewer host says about itself when nothing showed
 * (in the page): flags and numbers only.
 */
function viewerDiagnostic() {
  const host = window.dynoViewer;
  if (!host) {
    return { host: false };
  }
  const number = (o, keys) =>
    Object.fromEntries(
      keys.filter((k) => typeof o?.[k] === "number").map((k) => [k, o[k]]),
    );
  const viewer = host.viewer;
  const engine = viewer?.engine;
  const tileset = host.content?.tileset;
  const veil = document.querySelector(".viewer-engine > div[aria-hidden]");
  return {
    host: true,
    visibility: document.visibilityState,
    framesRendered: engine?.stats?.framesRendered,
    renderMode: engine?.renderMode,
    viewEnabled: viewer?.view?.enabled,
    framed: Boolean(host.focus),
    veilOpacity: veil ? getComputedStyle(veil).opacity : null,
    camera: number(viewer?.controller, ["range", "heading", "pitch"]),
    tileset: tileset
      ? {
          show: tileset.show,
          createdAt: tileset.createdAt,
          firstContentAt: tileset.firstContentAt,
          settledAt: tileset.settledAt,
          items: tileset.state?.itemList?.length,
          frame: tileset.state?.frame,
          lastChange: tileset.state?.lastChange,
          active: tileset.active,
          idle: tileset.idle,
          ...number(tileset.stats, [
            "tiles",
            "loaded",
            "loading",
            "requestsTotal",
            "inFlight",
            "maxInFlight",
            "canceled",
            "undrawn",
            "uploadQueue",
          ]),
        }
      : null,
  };
}

/**
 * One cold load of `url`: a new browser, a new profile, nothing cached. With
 * `firstPixel`, it waits for content on the screen (not the first frame),
 * records what `analyzeFirstPixel` reads, and, with `warm`, loads the page
 * again in the same browser (its HTTP cache, compiled code and pipeline
 * cache now warm) and returns that load as `warm`.
 */
async function coldLoad(
  chromium,
  url,
  {
    channel,
    headless,
    blockWork,
    cpuProfile,
    ion,
    allowRemote,
    firstPixel = false,
    warm = false,
    asset,
    waitMs = 45000,
  },
) {
  const profile = mkdtempSync(join(tmpdir(), "dyno-cold-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel,
    headless,
    viewport: { width: 1400, height: 900 },
    args: ["--enable-unsafe-webgpu", "--force_high_performance_gpu"],
    // The dev server's own certificate (DEV_HTTPS), made at its startup.
    ignoreHTTPSErrors: url.startsWith("https:"),
  });
  try {
    // The run's ion token, into sessionStorage before the page's scripts
    // run (headlessToken.mjs).
    await seedToken(context, ion?.token, [new URL(url).origin], {
      allowRemote,
      keys: ion?.keys,
    });
    const page = context.pages()[0] ?? (await context.newPage());
    const cdp = await context.newCDPSession(page);
    if (blockWork) {
      // Refused by the browser itself: `page.route` would hold every
      // request (each module too) for the driver to look at, a cost of its
      // own on a start of several hundred requests.
      await cdp.send("Network.enable");
      await cdp.send("Network.setBlockedURLs", { urls: ["*/work-api/*"] });
    }
    // The document's request on the profiler's clock (monotonic seconds),
    // which is where the page's clock starts, give or take a millisecond.
    let documentAt;
    if (cpuProfile) {
      await cdp.send("Network.enable");
      cdp.on("Network.requestWillBeSent", (e) => {
        if (e.type === "Document" && documentAt === undefined) {
          documentAt = e.timestamp;
        }
      });
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
      await cdp.send("Profiler.start");
    }
    await page.addInitScript(pageHooks);
    if (firstPixel) {
      await page.addInitScript(firstPixelHooks);
    }
    const errors = [];
    const redact = ion?.redact ?? redactor(undefined);
    page.on("console", (m) => {
      if (m.type() !== "error") {
        return;
      }
      // Ion turning the account's token away from a public asset (401 or
      // 404 at its endpoint) is the design: the evaluation token retries
      // (CS-1701), and the run records both round trips.
      if (
        firstPixel &&
        ION_ENDPOINT.test(m.location().url) &&
        /\b(401|404)\b/.test(m.text())
      ) {
        return;
      }
      errors.push(redact(m.text()).slice(0, 300));
    });
    page.on("pageerror", (e) => errors.push(redact(String(e)).slice(0, 300)));
    // Every request the page and its workers make (resource timing in the
    // page sees none of a worker's, and the content loads in one), on the
    // page's clock: wall-clock start less the page's time origin.
    const finished = [];
    const failed = [];
    page.on("requestfinished", async (r) => {
      const t = r.timing();
      if (t.startTime > 0) {
        // The status of a first-pixel load's requests, for ion's endpoint
        // round trips (404, then 200) and the tiles.
        const status = firstPixel
          ? (await r.response().catch(() => null))?.status()
          : undefined;
        finished.push({
          name: r.url(),
          wallStart: t.startTime,
          responseEnd: t.responseEnd,
          status,
        });
      }
    });
    page.on("requestfailed", (r) => {
      if (!WORK.test(r.url())) {
        failed.push(new URL(r.url()).pathname);
      }
    });
    const waitFor = firstPixel
      ? contentPresented
      : () => window.__coldStart?.marks.firstFrame;
    // One navigation's load, read once it has drawn (or never did).
    const attempt = async (profiled) => {
      finished.length = 0;
      failed.length = 0;
      errors.length = 0;
      await page.goto(url, { waitUntil: "commit" });
      const drew = await page
        .waitForFunction(waitFor, null, {
          timeout: firstPixel ? waitMs : 30000,
        })
        .then(
          () => true,
          () => false,
        );
      // Why nothing showed: numbers and flags from the viewer's host in the
      // page (the dev server's `dynoViewer`), never a URL or a token.
      const diagnostic =
        firstPixel && !drew
          ? await page.evaluate(viewerDiagnostic).catch(() => undefined)
          : undefined;
      const profile_ = profiled
        ? (await cdp.send("Profiler.stop")).profile
        : undefined;
      // Late requests of the start (a second viewer, the board) land too.
      await page.waitForTimeout(1500);
      const raw = await page.evaluate((withFirstPixel) => {
        const state = window.__coldStart;
        return {
          marks: state.marks,
          devices: state.devices,
          shaderModules: state.shaderModules,
          pipelines: state.pipelines,
          timeOrigin: performance.timeOrigin,
          ...(withFirstPixel
            ? {
                frames: state.frames,
                compiles: state.compiles,
                workers: state.workers,
                wasm: state.wasm,
                userMarks: performance
                  .getEntriesByType("mark")
                  .filter((e) => e.name.startsWith("dyno:"))
                  .map((e) => ({
                    name: e.name,
                    at: e.startTime,
                    detail: e.detail ?? undefined,
                  })),
              }
            : {}),
        };
      }, firstPixel);
      const resources = finished
        .filter(
          (r) => !r.name.startsWith("data:") && !r.name.startsWith("blob:"),
        )
        .map((r) => {
          const startTime = r.wallStart - raw.timeOrigin;
          return {
            name: r.name,
            startTime,
            responseEnd: startTime + Math.max(0, r.responseEnd),
            ...(r.status !== undefined ? { status: r.status } : {}),
          };
        })
        .sort((a, b) => a.startTime - b.startTime);
      return {
        drew,
        errors: [...errors],
        failed: [...failed],
        marks: raw.marks,
        devices: raw.devices,
        shaderModules: raw.shaderModules,
        pipelines: raw.pipelines,
        resources,
        ...(firstPixel
          ? {
              frames: raw.frames,
              compiles: raw.compiles,
              workers: raw.workers,
              wasm: raw.wasm,
              userMarks: raw.userMarks,
              asset,
              ...(diagnostic ? { diagnostic } : {}),
            }
          : {}),
        ...(profile_ && documentAt !== undefined && raw.marks.firstFrame
          ? {
              cpu: cpuByCategory(
                profile_,
                documentAt * 1e6,
                raw.marks.firstFrame,
              ),
            }
          : {}),
      };
    };
    const first = await attempt(cpuProfile);
    if (!(firstPixel && warm)) {
      return first;
    }
    // Warm: the same browser and profile, the page loaded again (through a
    // blank page, so the navigation isn't a change of hash alone).
    await page.goto("about:blank");
    return { ...first, warm: await attempt(false) };
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

/** All cores' busy and total CPU time so far, ms (any platform). */
function cpuTimes() {
  return cpus().reduce(
    (sum, c) => {
      const t = c.times;
      sum.busy += t.user + t.nice + t.sys + t.irq;
      sum.all += t.user + t.nice + t.sys + t.irq + t.idle;
      return sum;
    },
    { busy: 0, all: 0 },
  );
}

/** The busy share between two `cpuTimes()`, percent. */
function busyShare(a, b) {
  return b.all > a.all ? (100 * (b.busy - a.busy)) / (b.all - a.all) : 0;
}

/** How many preemptible processes a load's record and warning name. */
const PREEMPTIBLE_NAMED = 3;

/**
 * A busy share with macOS's preemptible system daemons taken out (CS-1742):
 * the same rule as Dyno's queue (CS-1721, CS-1724; the owner's, CS-1731: no
 * cap, they never count, whatever they use). `raw` is the whole machine's
 * busy share, percent, over a window; `split` is `cpuSplit()`'s reading
 * (undefined where the platform can't tell, so nothing is taken out). The
 * daemons' cores come from the one classifier the queue uses
 * (telemetry.mjs), not a list of this file's own. Never below 0: `ps`'s
 * figure is the scheduler's average over a few seconds, the window's is
 * exact.
 */
export function shareWithoutPreemptible(raw, split, cores = cpus().length) {
  const preemptibleCores = split?.preemptibleCores ?? 0;
  return {
    percent: Math.max(0, raw - (100 * preemptibleCores) / cores),
    preemptibleCores,
    preemptible: (split?.preemptible ?? []).slice(0, PREEMPTIBLE_NAMED),
  };
}

/** The daemons in words, "corespotlightd 1.6 cores, mds 0.3 cores". */
export function preemptibleText(preemptible) {
  return (preemptible ?? [])
    .map((p) => `${p.name} ${p.cores} cores`)
    .join(", ");
}

/**
 * The whole machine's CPU busy share over `ms`, percent, not counting the
 * preemptible daemons. `deps` is for tests: `times` (cpuTimes), `split`
 * (cpuSplit), `sleep`, `cores`.
 */
async function cpuBusy(ms = 1000, deps = {}) {
  const {
    times = cpuTimes,
    split = cpuSplit,
    sleep = (t) => new Promise((r) => setTimeout(r, t)),
    cores = cpus().length,
  } = deps;
  const a = times();
  await sleep(ms);
  const raw = busyShare(a, times());
  return { raw, ...shareWithoutPreemptible(raw, split(), cores) };
}

/**
 * Waits until the machine is quiet (CPU under `maxPercent` over a second,
 * not counting macOS's preemptible daemons) or `maxMs` passes, so other
 * work on the machine doesn't land in a load: the dev server's answers and
 * the page's parsing both need the CPU. `cpuPercent` is the figure that
 * was compared; `cpuPercentAll` is the same window with the daemons, and
 * `preemptible` names the largest of them, so a run says what it left out.
 */
export async function quietMachine(maxPercent, maxMs = 60000, deps = {}) {
  const now = deps.now ?? Date.now;
  const start = now();
  let busy = await cpuBusy(1000, deps);
  while (busy.percent >= maxPercent && now() - start < maxMs) {
    busy = await cpuBusy(1000, deps);
  }
  return {
    waitedMs: now() - start,
    cpuPercent: Math.round(busy.percent),
    cpuPercentAll: Math.round(busy.raw),
    preemptibleCores: busy.preemptibleCores,
    preemptible: busy.preemptible,
    quiet: busy.percent < maxPercent,
  };
}

/** The busy share since `before` (a `cpuTimes()`), percent, the same rule. */
function busyDuring(before) {
  return Math.round(
    shareWithoutPreemptible(busyShare(before, cpuTimes()), cpuSplit()).percent,
  );
}

/** ", not counting corespotlightd 1.6 cores" for a load's log line, else "". */
function leftOut(background) {
  const left = preemptibleText(background.preemptible);
  return left ? `, not counting preemptible ${left}` : "";
}

/** The reason a load's verdict gives for a machine that stayed busy. */
export function busyReason(background) {
  const left = preemptibleText(background.preemptible);
  return `the machine stayed busy (CPU ${background.cpuPercent}% after ${Math.round(background.waitedMs / 1000)} s${left ? `, not counting preemptible system work: ${left}` : ""})`;
}

/** VITE_ variables from an env file, for a child's environment only. */
function viteEnv(file) {
  if (!file) {
    return {};
  }
  const out = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) {
      out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  return out;
}

/** Terminal colors in a server's output. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

/** `env` without the ion token and the share keys (BUILD_SECRET_NAMES). */
const withoutSecrets = (env) =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => !BUILD_SECRET_NAMES.includes(name)),
  );

/**
 * The port the command's own server listens on. `--port` names one (a
 * leased port). Without it, the first free port from 5200 to 5299, the way
 * `dyno serve` picks (CS-772): a fixed default such as 4101 can be another
 * executor's leased port. The port chosen is said in the log. `pair` asks for
 * a free port whose next one is free too (the first-pixel build's server
 * takes `port + 1`). `free` says whether a port is free, so a test needs no
 * sockets.
 */
export async function coldStartPort(
  opts,
  { pair = false, free = portFree, log = () => {} } = {},
) {
  if (opts.port !== undefined) {
    return Number(opts.port);
  }
  const port = await freePort({
    free: async (candidate) =>
      (await free(candidate)) && (!pair || (await free(candidate + 1))),
  });
  log(
    `no --port given: chose free port ${port}${pair ? ` (and ${port + 1})` : ""}, from ${PORTS.from} to ${PORTS.to}, as dyno serve does`,
  );
  return port;
}

/** A Vite dev server for `root` on `port`, until `close()`. */
async function serveRoot(root, port, env, log) {
  const vite = viteCommand(root);
  const child = spawn(
    vite.command,
    [...vite.args, "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: root,
      // Without the secret names (CS-359): the run seeds what its pages
      // get. The tree's own env files still reach this server, as the
      // measurement serves the tree as its Vite command line does; the
      // pages coldstart loads take no key (Dyno's own views).
      env: withoutSecrets({ ...process.env, ...env }),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  const ready = new Promise((resolve, reject) => {
    const onData = (chunk) => {
      output += chunk;
      // Vite's ready line (without its colors), and the scheme it serves.
      const local = /Local:\s+(https?):\/\//.exec(output.replace(ANSI, ""));
      if (local) {
        resolve(local[1]);
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) =>
      reject(new Error(`vite exited (${code}): ${output.slice(-500)}`)),
    );
  });
  const scheme = await ready;
  log(`serving ${root} on ${port} (${scheme})`);
  return {
    base: `${scheme}://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        child.once("exit", resolve);
        child.kill("SIGTERM");
      }),
  };
}

function gitIn(cwd, args) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

/** The middle value (lower of the two middles for an even count). */
export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[(sorted.length - 1) >> 1] : undefined;
}

/**
 * The configurations whose median first frame without the board is over
 * `budgetMs` (or that never drew), from a cold-start run's results. Loads
 * that started on a machine that never got quiet are left out; a
 * configuration with none left can't be judged (`cantTell`), which fails
 * the check too: rerun it on a quieter machine.
 */
export function overBudget(results, budgetMs) {
  const out = [];
  const configs = [...new Set(results.runs.map((r) => r.config))];
  for (const config of configs) {
    const runs = results.runs.filter(
      (r) => r.config === config && r.scenario === "cold-browser-no-board",
    );
    if (!runs.length) {
      continue;
    }
    const quiet = runs.filter((r) => r.background?.quiet !== false);
    if (!quiet.length) {
      out.push({ config, cantTell: true });
      continue;
    }
    const value = median(quiet.map((r) => r.metrics.firstFrameMs));
    if (value === undefined || value > budgetMs) {
      out.push({ config, firstFrameMs: value });
    }
  }
  return out;
}

/**
 * The first-frame budget as a check, under the quiet bars the run had
 * (CS-1410; the owner's "Warn, don't stop", 2026-11-25). With every bar at
 * its default the budget stops the run: an over-budget configuration, or
 * one with no load on a quiet machine, exits 1. With any bar loosened the
 * machine is known to be busy, so the same findings are recorded as
 * warnings and the run still measures, ends and exits 0; its verdict says
 * it was measured on a busy machine. `bars` is busyMachine.mjs's record.
 * Returns { mode: "stop" | "warn", over, lines, exitCode }.
 */
export function budgetCheck(results, budgetMs, bars) {
  const busy = isBusyMachine(bars);
  const over = Number.isFinite(budgetMs) ? overBudget(results, budgetMs) : [];
  const lines = [];
  for (const o of over) {
    const finding = o.cantTell
      ? `can't tell: ${o.config} had no load on a quiet machine; rerun when it is`
      : `over budget: ${o.config} first frame ${o.firstFrameMs ?? "never"} ms (median of the loads on a quiet machine, without the board) > ${budgetMs} ms`;
    lines.push(
      busy ? `warning, not a stop (quiet bars are loosened): ${finding}` : finding,
    );
  }
  if (Number.isFinite(budgetMs) && !over.length) {
    lines.push(
      `within budget: median first frame ≤ ${budgetMs} ms (the goal is ${COLD_START_GOAL_MS} ms)`,
    );
  }
  const text = busyMachineText(bars);
  if (text) {
    lines.push(text);
  }
  return {
    mode: busy ? "warn" : "stop",
    over,
    lines,
    exitCode: over.length && !busy ? 1 : 0,
  };
}

/**
 * Measures, and returns the results in the store's run format: one run per
 * repetition, scene "dyno-viewer" (or the route), scenario per board
 * setting, configuration per served commit.
 */
export async function measureColdStart(
  opts,
  {
    root,
    log,
    // The ion token (headlessToken.mjs), resolved once for every load. Dyno's
    // pages need none of their own, so the Keychain isn't read.
    ion = runIon(root, { needed: false }),
    // Seeding into pages off this machine (--url): --allow-remote-token.
    allowRemote = false,
  },
) {
  log(ion.note);
  const { chromium } = await import("@playwright/test");
  const channel = String(opts.browser ?? process.env.BENCH_CHANNEL ?? "msedge");
  const headless = !process.env.BENCH_HEADED;
  const route = String(opts.route ?? "/viewer");
  const reps = Number(opts.reps ?? 5);
  // Chosen when a server of its own is first needed (not with --url).
  let chosenPort;
  const portOf = async () =>
    (chosenPort ??= await coldStartPort(opts, { log }));
  const boards = String(opts.board ?? "with,without").split(",");
  // Main-thread time by category: the profiler costs a little time of its
  // own, so profiled runs say so (`cpuProfile` in the results).
  const cpuProfile = Boolean(opts.profile);
  // Each load waits for the machine to be this quiet (CPU %, --quiet).
  const quietPercent = Number(opts.quiet ?? 25);
  // `--https`: served over TLS (the dev server's DEV_HTTPS), so the
  // browser speaks HTTP/2 to it, many requests on one connection, where
  // HTTP/1.1 holds six at a time.
  const env = {
    ...viteEnv(opts["env-file"] && String(opts["env-file"])),
    ...(opts.https ? { DEV_HTTPS: "1" } : {}),
  };
  // This tree served by its own Vite unless a URL or other trees are given.
  const targets = opts.url
    ? [{ url: String(opts.url), dir: root }]
    : String(opts.roots ?? root)
        .split(",")
        .map((dir) => ({ dir }));
  const runs = [];
  const configs = targets.map((target) => {
    const sha = gitIn(target.dir, ["rev-parse", "HEAD"]);
    const dirty = gitIn(target.dir, [
      "status",
      "--porcelain",
      "--untracked-files=no",
    ]);
    // This tree is "dyno" in every run, so trends and change points follow
    // it across commits (results.commit says which); another tree is named
    // by its commit.
    const own = resolve(target.dir) === resolve(root);
    return {
      id: `dyno${own ? "" : `@${sha.slice(0, 10)}${dirty ? "+dirty" : ""}`}${opts.https || String(target.url).startsWith("https:") ? "+https" : ""}`,
      commit: sha,
      subject: gitIn(target.dir, ["log", "-1", "--format=%s"]),
      date: gitIn(target.dir, ["log", "-1", "--format=%cI"]),
    };
  });
  const open = async (target, warmLoads) => {
    const server = target.url
      ? { base: target.url.replace(/\/$/, ""), close: async () => {} }
      : await serveRoot(target.dir, await portOf(), env, log);
    // Warm the server (its module transforms), as a long-running one is.
    try {
      for (let i = 0; i < warmLoads; i++) {
        await coldLoad(chromium, `${server.base}/#${route}`, {
          channel,
          headless,
          blockWork: true,
          ion,
          allowRemote,
        });
      }
    } catch (error) {
      // A server that was started is not left running.
      await server.close();
      throw error;
    }
    return server;
  };
  const measure = async (index, server, rep) => {
    const config = configs[index].id;
    const url = `${server.base}/#${route}`;
    // Alternate the board settings within each repetition.
    for (const board of rep % 2 ? [...boards].reverse() : boards) {
      const blockWork = board === "without";
      const background = await quietMachine(quietPercent);
      const busyBefore = cpuTimes();
      const load = await coldLoad(chromium, url, {
        channel,
        headless,
        blockWork,
        cpuProfile,
        ion,
        allowRemote,
      });
      // The whole machine during the load, this load's browser included.
      background.duringPercent = busyDuring(busyBefore);
      const analysis = analyzeColdStart(load);
      const ok = load.drew;
      runs.push({
        scene: `dyno${route.replace(/\//g, "-")}`,
        sceneTitle: `Dyno's #${route}, cold browser`,
        scenario: blockWork ? "cold-browser-no-board" : "cold-browser",
        config,
        rep,
        motionSeconds: 0,
        metrics: { status: ok ? "ok" : "failed", ...analysis.metrics },
        background,
        validity: {
          verdict: !ok
            ? "invalid"
            : load.errors.length || !background.quiet
              ? "warning"
              : "valid",
          reasons: [
            ...(!ok ? ["never drew within 30 s"] : []),
            ...(!background.quiet
              ? [
                  busyReason(background),
                ]
              : []),
            ...load.errors.map((e) => `console: ${e}`),
          ],
        },
        phases: analysis.phases,
        ...(load.cpu ? { cpu: load.cpu } : {}),
        frameData: analysis.frameData,
        frameDataRequests: analysis.frameDataRequests,
        duplicates: analysis.duplicates,
        failedRequests: load.failed,
        // The first repetition's requests, in order: [path, start, end].
        ...(rep === 0
          ? {
              requestLog: load.resources.map((r) => [
                requestLabel(r.name, server.base),
                Math.round(r.startTime),
                Math.round(r.responseEnd),
              ]),
            }
          : {}),
        marks: Object.fromEntries(
          Object.entries(load.marks).map(([k, v]) => [k, Math.round(v)]),
        ),
      });
      const m = analysis.metrics;
      log(
        `${config} ${blockWork ? "no board" : "board   "} rep ${rep} (CPU ${background.cpuPercent}% before, ${background.duringPercent}% during${leftOut(background)}): first frame ${m.firstFrameMs ?? "never"} ms | ${analysis.phases.map((p) => `${p.name} ${p.ms}`).join(" · ")} | ${m.moduleRequests} modules, ${m.devices} device${m.devices === 1 ? "" : "s"}, ${m.pipelines} pipelines, ${m.duplicateFetches} repeated requests${
          load.cpu
            ? ` | main thread: ${Object.entries(load.cpu)
                .filter(([, v]) => v >= 10)
                .map(([k, v]) => `${k} ${v}`)
                .join(", ")}`
            : ""
        }`,
      );
    }
  };
  if (opts.interleave && targets.length > 1) {
    // Each repetition serves every tree in turn (in alternating order), so
    // a burst of other work on the machine lands on all of them alike.
    for (let rep = 0; rep < reps; rep++) {
      const order = [...targets.keys()];
      for (const index of rep % 2 ? order.reverse() : order) {
        const server = await open(targets[index], 1);
        try {
          await measure(index, server, rep);
        } finally {
          await server.close();
        }
      }
    }
  } else {
    for (const [index, target] of targets.entries()) {
      const server = await open(target, 2);
      try {
        for (let rep = 0; rep < reps; rep++) {
          await measure(index, server, rep);
        }
      } finally {
        await server.close();
      }
    }
  }
  return {
    runs,
    configs,
    browser: channel === "msedge" ? "Microsoft Edge" : channel,
    headless,
    cpuProfile,
  };
}

// ------------------------------------------------------------ first pixel

/** The routes a first-pixel run measures without `--route` (CS-1702). */
export const FIRST_PIXEL_ROUTES = [
  // New York City buildings as the owner opens them, and framed on Lower
  // Manhattan (`at`), where the buildings' tiles are what the view asks for.
  "/viewer?asset=75343",
  "/viewer?asset=75343&at=-74.0188,40.6911,1500",
  "/viewer",
];

/** First-pixel metrics a run records, with labels and units for reports. */
export const FIRST_PIXEL_METRICS = [
  ["firstPixelMs", "first frame with content", "ms"],
  ["skyFrameMs", "first frame (the sky and globe)", "ms"],
  ["contentInWorldMs", "content in the world", "ms"],
  ["tilesetRootMs", "tileset root parsed", "ms"],
  ["pipelineRounds", "pipeline compile rounds", ""],
  ["ionRoundTrips", "ion endpoint round trips for the asset", ""],
];

/** A Vite dev server's start, off Windows through npx and on it through Node. */
function viteCommand(root) {
  return process.platform === "win32"
    ? { command: process.execPath, args: [join(root, "node_modules", "vite", "bin", "vite.js")] }
    : { command: "npx", args: ["vite"] };
}

/**
 * The scene name for a route: `dyno-viewer`, and with a query
 * `dyno-viewer-asset-75343`.
 */
export function routeScene(route) {
  const [path, query = ""] = String(route).split("?");
  const tail = query.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
  return `dyno${path.replace(/\//g, "-")}${tail ? `-${tail}` : ""}`;
}

/** Dyno's page on a server, at `route`: at the root of each (dev, build, --url). */
export function firstPixelUrl(base, route) {
  return `${base}/#${route}`;
}

/** An error's first lines in words, for a log (never a stack). */
const errorText = (error) =>
  (error instanceof Error ? error.message : String(error))
    .split(/\r?\n/)
    .filter((line) => line.trim() && !/^Call log:/.test(line))
    .slice(0, 3)
    .join(" ")
    .slice(0, 400);

/**
 * Time to first pixel (CS-1702, firstPixel.mjs): the routes in `--route`
 * (default FIRST_PIXEL_ROUTES), each served by the dev server and a
 * production build (`--served`), `--reps` times, every load cold (a new,
 * empty profile) and warm (the same browser, loaded again). One run record
 * per load, `scenario` `<cold|warm>-<dev|build>`, the stages in `stages`.
 *
 * Nothing fails silently, and nothing measured is lost to a later failure:
 * a server that can't start, and a load that throws, are logged with why
 * (redacted) and returned in `problems`; a load that throws is also a run
 * of its own, invalid, with the reason; the other servers and loads go on.
 * `deps` replaces the browser, the page load, the servers and the quiet
 * wait, for tests (`chromium`, `coldLoad`, `open`, `quiet`).
 */
export async function measureFirstPixel(
  opts,
  {
    root,
    log,
    ion = runIon(root, { needed: false }),
    allowRemote = false,
    deps = {},
  },
) {
  log(ion.note);
  const chromium =
    deps.chromium ?? (await import("@playwright/test")).chromium;
  const load = deps.coldLoad ?? coldLoad;
  const wait = deps.quiet ?? quietMachine;
  const channel = String(opts.browser ?? process.env.BENCH_CHANNEL ?? "msedge");
  const headless = !process.env.BENCH_HEADED;
  const routes = opts.route ? [String(opts.route)] : FIRST_PIXEL_ROUTES;
  const reps = Number(opts.reps ?? 3);
  // Chosen when a server of its own is first needed (not with --url). The
  // build's server takes the next port, so both must be free.
  let chosenPort;
  const portOf = async () =>
    (chosenPort ??= await coldStartPort(opts, { pair: true, log }));
  const quietPercent = Number(opts.quiet ?? 25);
  const served = String(opts.served ?? (opts.url ? "url" : "dev,build"))
    .split(",")
    .map((x) => x.trim());
  const warm = !opts["no-warm"];
  // How long a load may take to show content, ms (--wait, seconds).
  const waitMs = Number(opts.wait ?? 45) * 1000;
  const env = viteEnv(opts["env-file"] && String(opts["env-file"]));
  const sha = gitIn(root, ["rev-parse", "HEAD"]);
  const dirty = gitIn(root, ["status", "--porcelain", "--untracked-files=no"]);
  const configs = served.map((kind) => ({
    id: `dyno${kind === "build" ? "+build" : ""}`,
    commit: sha,
    subject: gitIn(root, ["log", "-1", "--format=%s"]),
    date: gitIn(root, ["log", "-1", "--format=%cI"]),
    served: kind,
    dirty: Boolean(dirty),
  }));
  const runs = [];
  /** What failed, one entry per server or load, in words. */
  const problems = [];
  const problem = (what, error) => {
    const text = `${what}: ${ion.redact(errorText(error))}`;
    problems.push(text);
    log(`FAILED ${text}`);
  };
  const open =
    deps.open ??
    (async (kind) => {
      if (kind === "url") {
        return {
          base: String(opts.url).replace(/\/$/, ""),
          close: async () => {},
        };
      }
      if (kind === "build") {
        // The working tree frozen as a commit and built for production, once
        // per commit (frozen.mjs), as `dyno suite run` serves it.
        const { freezeTree, checkoutFrozen, serveBuild } =
          await import("./frozen.mjs");
        const { SPECS_DATA } = await import("./store.mjs");
        const { framesDataDirectory } =
          await import("../../scripts/frameData.mjs");
        // A build has no dev server's middleware behind it: the page asks
        // for the results' and the releases' indexes, and fails without
        // them. It gets empty ones, so a production load carries none of
        // the history the dev page reads (its run summaries).
        const empty = mkdtempSync(join(tmpdir(), "dyno-empty-"));
        mkdirSync(join(empty, "bench-results"));
        mkdirSync(join(empty, "cesium-release"));
        writeFileSync(
          join(empty, "bench-results", "index.json"),
          JSON.stringify({ directory: "", runs: [], summaries: [] }),
        );
        writeFileSync(
          join(empty, "cesium-release", "index.json"),
          JSON.stringify({ installed: [], recent: [] }),
        );
        const frozen = freezeTree(root);
        const tree = checkoutFrozen(frozen.repo, frozen.sha);
        // Dyno's page imports the handbook's generated data (not committed,
        // written by `npm run handbook:data`, which builds the packages): a
        // copy from the main checkout when it has one, else empty files.
        // The viewer never reads them; they only have to resolve.
        const generated = join(tree, "handbook", "generated");
        if (!existsSync(join(generated, "data.json"))) {
          mkdirSync(generated, { recursive: true });
          const main = mainCheckoutRoot(root);
          for (const name of ["data.json", "reference.json"]) {
            const from = main && join(main, "handbook", "generated", name);
            if (from && existsSync(from)) {
              copyFileSync(from, join(generated, name));
            } else {
              writeFileSync(join(generated, name), "{}");
            }
          }
        }
        const frames = framesDataDirectory();
        const server = await serveBuild(tree, frozen.sha, {
          directories: {
            "/specs-data": SPECS_DATA,
            "/bench-results": join(empty, "bench-results"),
            "/cesium-release": join(empty, "cesium-release"),
            ...(existsSync(join(frames, "manifest.json"))
              ? { "/frames-data": frames }
              : {}),
          },
          port: (await portOf()) + 1,
          log,
          secrets: [ion.token],
          keys: ion.keys,
          // Dyno's own page (the root's index.html), which the suite's
          // build leaves out, in a folder of its own.
          pages: { dyno: "index.html" },
          outName: "dist-dyno",
        });
        return {
          base: server.resolvedUrls.local[0].replace(/\/$/, ""),
          close: async () => {
            await server.close();
            rmSync(empty, { recursive: true, force: true });
          },
        };
      }
      const server = await serveRoot(root, await portOf(), env, log);
      // Warm the dev server (its module transforms), as a long-running one is.
      try {
        for (let i = 0; i < 2; i++) {
          await load(chromium, firstPixelUrl(server.base, "/viewer"), {
            channel,
            headless,
            blockWork: true,
            ion,
            allowRemote,
          });
        }
      } catch (error) {
        // A server that was started is not left running.
        await server.close();
        throw error;
      }
      return server;
    });
  /** One load's run records: the cold load, and the warm one after it. */
  const record = ({ one, cache, kind, index, route, rep, background }) => {
    const analysis = analyzeFirstPixel(one);
    const ok = one.drew && analysis.metrics.firstPixelMs !== undefined;
    runs.push({
      scene: routeScene(route),
      sceneTitle: `Dyno's #${route}, first pixel`,
      scenario: `${cache}-${kind}`,
      config: configs[index].id,
      rep,
      motionSeconds: 0,
      metrics: { status: ok ? "ok" : "failed", ...analysis.metrics },
      background,
      validity: {
        verdict: !ok
          ? "invalid"
          : one.errors.length || !background.quiet
            ? "warning"
            : "valid",
        reasons: [
          ...(!ok ? [`never showed content within ${waitMs / 1000} s`] : []),
          ...(!background.quiet
            ? [
                busyReason(background),
              ]
            : []),
          ...one.errors.map((e) => `console: ${e}`),
        ],
      },
      phases: analysis.phases,
      stages: analysis.stages,
      ...(analysis.firstTiles ? { firstTiles: analysis.firstTiles } : {}),
      failedRequests: one.failed,
      ...(one.diagnostic ? { diagnostic: one.diagnostic } : {}),
      ...(rep === 0 ? { requestLog: analysis.requestLog } : {}),
      marks: Object.fromEntries(
        Object.entries(one.marks).map(([k, v]) => [k, Math.round(v)]),
      ),
    });
    const m = analysis.metrics;
    log(
      `${configs[index].id} ${cache} ${route} rep ${rep} (CPU ${background.cpuPercent}% before${leftOut(background)}): first pixel ${m.firstPixelMs ?? "never"} ms, sky ${m.skyFrameMs ?? "never"} ms | ${analysis.phases.map((p) => `${p.name} ${p.ms}`).join(" · ")} | ${m.ionRoundTrips} ion round trip${m.ionRoundTrips === 1 ? "" : "s"}, ${m.pipelineRounds} compile round${m.pipelineRounds === 1 ? "" : "s"}`,
    );
    if (!ok) {
      problems.push(
        `${kind} ${route} ${cache} rep ${rep}: never showed content within ${waitMs / 1000} s`,
      );
      // Why nothing showed, for whoever reads the log: the viewer's marks,
      // the page's errors, and the requests by path (never a query, which
      // may hold a token).
      const clip = (text) =>
        text.length > 1800 ? `${text.slice(0, 1800)}…` : text;
      log(
        (ion?.redact ?? redactor(undefined))(clip(
          `  no content: diagnostic ${JSON.stringify(one.diagnostic ?? null)}; marks ${(one.userMarks ?? []).map((u) => `${u.name} ${Math.round(u.at)}`).join(", ") || "none"}; errors ${one.errors.join(" | ") || "none"}; failed ${one.failed.join(", ") || "none"}; requests ${analysis.requestLog.map(([name, a, b, status]) => `${name} ${status ?? ""} ${a}-${b}`).join("; ")}`,
        )),
      );
    }
  };
  for (const [index, kind] of served.entries()) {
    let server;
    try {
      server = await open(kind);
    } catch (error) {
      problem(`${kind} server didn't start`, error);
      continue;
    }
    try {
      for (let rep = 0; rep < reps; rep++) {
        for (const route of rep % 2 ? [...routes].reverse() : routes) {
          const asset = routeAsset(route);
          const background = await wait(quietPercent);
          const busyBefore = cpuTimes();
          let result;
          try {
            result = await load(
              chromium,
              firstPixelUrl(server.base, route),
              {
                channel,
                headless,
                blockWork: true,
                ion,
                allowRemote,
                firstPixel: true,
                warm,
                asset,
                waitMs,
              },
            );
          } catch (error) {
            // A load that throws is a run of its own, invalid, with why.
            problem(`${kind} ${route} rep ${rep}`, error);
            runs.push({
              scene: routeScene(route),
              sceneTitle: `Dyno's #${route}, first pixel`,
              scenario: `cold-${kind}`,
              config: configs[index].id,
              rep,
              motionSeconds: 0,
              metrics: { status: "failed" },
              background,
              validity: {
                verdict: "invalid",
                reasons: [
                  `the load failed: ${ion.redact(errorText(error))}`,
                ],
              },
            });
            continue;
          }
          background.duringPercent = busyDuring(busyBefore);
          for (const [cache, one] of [
            ["cold", result],
            ...(result.warm ? [["warm", result.warm]] : []),
          ]) {
            record({ one, cache, kind, index, route, rep, background });
          }
        }
      }
    } finally {
      await server.close().catch((error) => problem(`${kind} server close`, error));
    }
  }
  return {
    runs,
    configs,
    browser: channel === "msedge" ? "Microsoft Edge" : channel,
    headless,
    cpuProfile: false,
    routes,
    served,
    warm,
    problems,
  };
}
