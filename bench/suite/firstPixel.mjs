// Time to first pixel of Dyno's viewer, stage by stage (CS-1702).
//
// `dyno suite coldstart --first-pixel` loads a viewer route
// (`#/viewer?asset=75343`, or the default sample) in a browser and reads how
// long it took, from navigation to the first presented frame that has
// content in it, split by what the load waited for:
//
// - module load: the page's scripts, up to the engine's start;
// - worker start: each worker made, to its first message back;
// - WebAssembly loads: cesium-runtime, Draco and Basis, as their fetches;
// - device creation: the adapter asked for, then the device;
// - engine and viewer: the device to the host's mark `dyno:host-ready`;
// - pipeline compiles, in rounds: the browser's `createRenderPipeline` and
//   `createComputePipeline` calls (and their async forms), grouped by when
//   they overlap, as CS-764 counts rounds; and when the engine's later
//   round started and why, from the mark `dyno:later-round` (CS-1720);
// - ion's endpoint: each round trip for the content asset (two when the
//   account's token is turned away with 404 and the evaluation token
//   retries, CS-1701);
// - the tileset's root file, to the mark `dyno:tileset-root`;
// - the first tile: its fetch, then its decode and upload, from the
//   engine's own pipeline figures at first content (`Tileset3D.pipeline`);
// - the first presented frame with content: from the mark
//   `dyno:first-content` (the engine's `Tileset3D.firstContentAt`, or the
//   model placed) to the animation frame after the first GPU submit made at
//   or after it.
//
// Every figure comes from the browser's own clock and the marks the engine
// and Dyno's viewer already leave (`views/loadStages.ts`); the hooks here
// wrap calls but add no work to the engine's frames beyond a timestamp per
// submit. Pure analysis (`analyzeFirstPixel`) is separate from the browser
// (coldStart.mjs drives it), so tests feed it.
//
// What it can't see: a WebAssembly module compiled inside a worker (only
// its fetch shows), and a request a worker makes through a cache.

/** Requests that are the page's modules (Vite's dev server serves each). */
export const MODULE =
  /\.(m?[jt]sx?|css)(\?|$)|\/@vite\/|\/@id\/|\/@fs\/.*\.(m?[jt]sx?)(\?|$)|\/node_modules\/\.vite\/deps\//;
/** The frames store's files. */
export const FRAME_DATA = /\/frames-data\//;
/** WebAssembly the engine loads, by name (dev and hashed builds alike). */
export const WASM = {
  "cesium-runtime": /cesium_runtime[^/]*\.wasm(\?|$)/,
  Draco: /draco_decoder[^/]*\.wasm(\?|$)/,
  Basis: /basis_transcoder[^/]*\.wasm(\?|$)/,
};
/** Ion's endpoint request: `/v1/assets/<id>/endpoint`. */
export const ION_ENDPOINT = /\/v1\/assets\/(\d+)\/endpoint(?:[?#]|$)/;
/** A tileset's root file. */
const ROOT_FILE = /\/(?:tileset|root)\.json(?:[?#]|$)/;

/** The viewer's marks (views/loadStages.ts's `MARK`, which a test holds to). */
export const MARKS = {
  hostReady: "dyno:host-ready",
  loadStart: "dyno:load-start",
  tilesetRoot: "dyno:tileset-root",
  framed: "dyno:framed",
  firstContent: "dyno:first-content",
  laterRound: "dyno:later-round",
};

/**
 * Hooks installed before the page's own scripts, after coldStart.mjs's
 * `pageHooks` (which makes `window.__coldStart`): the presented frames, the
 * pipeline compiles, the workers and the main thread's WebAssembly, each
 * with times on the page's clock. Runs in the page; plain JavaScript only.
 */
export function firstPixelHooks() {
  const state = window.__coldStart;
  if (!state) {
    return;
  }
  state.frames = [];
  state.compiles = [];
  state.workers = [];
  state.wasm = [];
  // Each submit to the GPU, and the animation frame after it (when the
  // browser presents what it drew): [submitted, presented]. Not a loop of
  // our own: one callback per submit, only once a canvas has been drawn to.
  const queue = window.GPUQueue?.prototype;
  if (queue) {
    const submit = queue.submit;
    queue.submit = function (...args) {
      const out = submit.apply(this, args);
      if (state.canvas && state.frames.length < 4000) {
        const at = performance.now();
        requestAnimationFrame(() => state.frames.push([at, performance.now()]));
      }
      return out;
    };
  }
  // Pipeline compiles: the call, and for the async forms the promise's end.
  const device = window.GPUDevice?.prototype;
  if (device) {
    for (const [name, isAsync] of [
      ["createRenderPipeline", false],
      ["createComputePipeline", false],
      ["createRenderPipelineAsync", true],
      ["createComputePipelineAsync", true],
    ]) {
      const original = device[name];
      if (!original) {
        continue;
      }
      device[name] = function (...args) {
        const start = performance.now();
        const out = original.apply(this, args);
        if (state.compiles.length < 4000) {
          const entry = [start, performance.now()];
          state.compiles.push(entry);
          if (isAsync && out && typeof out.then === "function") {
            const end = () => {
              entry[1] = performance.now();
            };
            return out.then(
              (value) => {
                end();
                return value;
              },
              (error) => {
                end();
                throw error;
              },
            );
          }
        }
        return out;
      };
    }
  }
  // Workers: made, and the first message back (a worker that starts a task
  // reports with its first result, so this is start plus that first task).
  const NativeWorker = window.Worker;
  if (NativeWorker) {
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        super(url, options);
        let file;
        try {
          file = new URL(String(url), location.href).pathname.split("/").pop();
        } catch {
          file = "";
        }
        const record = { file, created: performance.now(), first: undefined };
        state.workers.push(record);
        this.addEventListener(
          "message",
          () => {
            record.first = performance.now();
          },
          { once: true },
        );
      }
    };
  }
  // WebAssembly on the main thread: compile and instantiate calls.
  for (const name of [
    "compile",
    "instantiate",
    "compileStreaming",
    "instantiateStreaming",
  ]) {
    const original = window.WebAssembly?.[name];
    if (!original) {
      continue;
    }
    window.WebAssembly[name] = function (...args) {
      const entry = [name, performance.now(), undefined];
      state.wasm.push(entry);
      const done = () => {
        entry[2] = performance.now();
      };
      return original.apply(this, args).then(
        (value) => {
          done();
          return value;
        },
        (error) => {
          done();
          throw error;
        },
      );
    };
  }
}

const safeUrl = (name) => {
  try {
    return new URL(name);
  } catch {
    return undefined;
  }
};

const round = (x) => (x === undefined ? undefined : Math.round(x));
const minOf = (list) => (list.length ? Math.min(...list) : undefined);
const maxOf = (list) => (list.length ? Math.max(...list) : undefined);

/**
 * Pipeline compiles grouped into rounds: a compile belongs to the round
 * before it when it starts before that round has ended (they overlap), and
 * starts a new one when everything before it had finished. `compiles` is
 * `[start, end]` pairs, ms. Returns `{ from, to, count }` per round.
 */
export function compileRounds(compiles) {
  const sorted = [...compiles]
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b))
    .sort((x, y) => x[0] - y[0]);
  const rounds = [];
  for (const [start, end] of sorted) {
    const last = rounds.at(-1);
    if (last && start < last.to) {
      last.to = Math.max(last.to, end);
      last.count++;
    } else {
      rounds.push({ from: start, to: end, count: 1 });
    }
  }
  return rounds;
}

/**
 * The route's ion asset, when it names one (`?asset=75343`), else
 * undefined: the default sample loads no ion asset.
 */
export function routeAsset(route) {
  const query = String(route).split("?")[1] ?? "";
  const asset = new URLSearchParams(query).get("asset");
  return asset && /^[1-9]\d{0,15}$/.test(asset) ? asset : undefined;
}

/**
 * The first presented frame whose submit came at or after `at`: its
 * presentation time (the animation frame after the submit), or undefined.
 * `frames` is `[submitted, presented]` pairs, ms.
 */
export function firstFrameAfter(frames, at) {
  if (at === undefined) {
    return undefined;
  }
  let best;
  for (const [submitted, presented] of frames) {
    if (submitted >= at && (best === undefined || presented < best)) {
      best = presented;
    }
  }
  return best;
}

/**
 * One load's stages and metrics. `raw` is what the page and the driver
 * recorded (all times ms on the page's clock, since navigation began):
 *
 * - marks: coldStart.mjs's (`adapter`, `device`, `host`, `firstFrame`);
 * - userMarks: Dyno's viewer's, `[{ name, at, detail }]`;
 * - resources: every request, `[{ name, startTime, responseEnd, status }]`
 *   (`name` a full URL; nothing here is kept but its path and host);
 * - frames, compiles, workers, wasm: `firstPixelHooks`'s;
 * - asset: the route's ion asset id, or undefined.
 *
 * Pure: it reads nothing but `raw`.
 */
export function analyzeFirstPixel(raw) {
  const {
    marks = {},
    userMarks = [],
    resources = [],
    frames = [],
    compiles = [],
    workers = [],
    asset,
  } = raw;
  // The last mark of a name: React's StrictMode (the dev server) makes the
  // engine twice, and the one the page keeps is the later one.
  const userMark = (name) => userMarks.findLast((m) => m.name === name);
  const at = (name) => userMark(name)?.at;
  const adapter = marks.adapter;
  const hostReady = at(MARKS.hostReady) ?? marks.host;
  const rootMark = at(MARKS.tilesetRoot);
  const contentAt = at(MARKS.firstContent);
  const firstContent = userMark(MARKS.firstContent);
  const firstPixel = firstFrameAfter(frames, contentAt);

  const modules = resources.filter(
    (r) =>
      MODULE.test(r.name) && (adapter === undefined || r.startTime < adapter),
  );
  const modulesEnd = maxOf(modules.map((r) => r.responseEnd));

  const stages = [];
  const stage = (id, name, from, to, extra = {}) => {
    if (from === undefined || to === undefined) {
      return;
    }
    stages.push({
      id,
      name,
      from: round(from),
      to: round(Math.max(from, to)),
      ms: round(Math.max(0, to - from)),
      ...extra,
    });
  };

  stage("modules", "Module load", 0, modulesEnd);
  // Workers made, and the earliest first message back.
  const made = workers.filter((w) => w.created !== undefined);
  if (made.length) {
    const firsts = made.map((w) => w.first).filter((t) => t !== undefined);
    stage(
      "workers",
      "Worker start",
      minOf(made.map((w) => w.created)),
      minOf(firsts),
      { count: made.length },
    );
  }
  // WebAssembly: each module's fetch (a worker's compile isn't seen), and
  // the main thread's compile and instantiate calls.
  for (const [name, pattern] of Object.entries(WASM)) {
    const requests = resources.filter((r) => pattern.test(r.name));
    stage(
      `wasm:${name}`,
      `WebAssembly: ${name}`,
      minOf(requests.map((r) => r.startTime)),
      maxOf(requests.map((r) => r.responseEnd)),
      { count: requests.length },
    );
  }
  const wasmCalls = raw.wasm?.filter(([, a, b]) => a !== undefined && b !== undefined);
  if (wasmCalls?.length) {
    stage(
      "wasm:main",
      "WebAssembly: compile on the main thread",
      minOf(wasmCalls.map(([, a]) => a)),
      maxOf(wasmCalls.map(([, , b]) => b)),
      { count: wasmCalls.length },
    );
  }
  stage("device", "Device creation", adapter, marks.device);
  stage("engine", "Engine and viewer made", marks.device, hostReady);

  // Pipeline compiles, round by round, up to the first pixel.
  const rounds = compileRounds(
    compiles.filter(([a]) => firstPixel === undefined || a <= firstPixel),
  );
  rounds.forEach((round_, index) =>
    stage(
      `compile:${index + 1}`,
      `Pipeline compiles, round ${index + 1}`,
      round_.from,
      round_.to,
      { count: round_.count },
    ),
  );

  // The engine's later compile round starting (CS-1720): a point, with
  // what started it (a content worker's first message, or the bound).
  const laterRound = userMark(MARKS.laterRound);
  if (laterRound) {
    const trigger = laterRound.detail?.trigger;
    stage(
      "later-round",
      `Later compile round starts${typeof trigger === "string" ? ` (${trigger})` : ""}`,
      laterRound.at,
      laterRound.at,
      typeof trigger === "string" ? { trigger } : {},
    );
  }

  // Ion's endpoint for the content asset: every round trip, in order.
  const endpoints = resources
    .filter((r) => {
      const m = ION_ENDPOINT.exec(r.name);
      return m && m[1] === asset;
    })
    .sort((a, b) => a.startTime - b.startTime);
  endpoints.forEach((r, index) =>
    stage(
      `ion:${index + 1}`,
      `Ion endpoint, round trip ${index + 1}`,
      r.startTime,
      r.responseEnd,
      { status: r.status },
    ),
  );
  const otherEndpoints = resources.filter((r) => {
    const m = ION_ENDPOINT.exec(r.name);
    return m && m[1] !== asset;
  }).length;

  // The root file: the first root request after the last endpoint (or the
  // host), to the engine's mark of it parsed.
  const afterEndpoint = Math.max(
    hostReady ?? 0,
    maxOf(endpoints.map((r) => r.responseEnd)) ?? 0,
  );
  const root = resources
    .filter((r) => ROOT_FILE.test(r.name) && r.startTime >= afterEndpoint - 1)
    .sort((a, b) => a.startTime - b.startTime)[0];
  if (root) {
    stage(
      "root",
      "Tileset root file",
      root.startTime,
      rootMark ?? root.responseEnd,
      { status: root.status },
    );
  }

  // The first tile: the first request for content beside the root after it.
  let tile;
  if (root) {
    const rootUrl = safeUrl(root.name);
    const directory = rootUrl?.pathname.replace(/[^/]*$/, "");
    const content = resources
      .filter((r) => {
        if (r === root || r.startTime < root.responseEnd - 1) {
          return false;
        }
        const u = safeUrl(r.name);
        return (
          u &&
          rootUrl &&
          u.origin === rootUrl.origin &&
          u.pathname.startsWith(directory) &&
          !ROOT_FILE.test(r.name) &&
          !MODULE.test(r.name)
        );
      })
      .sort((a, b) => a.startTime - b.startTime);
    tile = content[0];
    if (tile) {
      stage("tile-fetch", "First tile: fetch", tile.startTime, tile.responseEnd, {
        status: tile.status,
      });
    }
  }
  // Decode and upload: the engine's own figures for the first tiles.
  const pipeline = firstContent?.detail;
  if (tile && pipeline && contentAt !== undefined) {
    // After the fetch ends, up to the content in the world.
    stage("tile-decode-upload", "First tile: decode and upload", tile.responseEnd, contentAt);
  }
  stage(
    "frame",
    "First presented frame with content",
    contentAt,
    firstPixel,
  );

  const metrics = {
    firstPixelMs: round(firstPixel),
    skyFrameMs: round(marks.firstFrame),
    contentInWorldMs: round(contentAt),
    modulesMs: round(modulesEnd),
    deviceMs: round(marks.device),
    engineMs: round(hostReady),
    tilesetRootMs: round(rootMark),
    pipelineRounds: rounds.length,
    ionRoundTrips: endpoints.length,
    ionOtherEndpoints: otherEndpoints,
    requests: resources.length,
    moduleRequests: modules.length,
  };

  // The critical path, end to end: each phase starts where the one before
  // ended (the stages above overlap; these don't).
  const edges = [
    ["modules", metrics.modulesMs],
    ["device", metrics.deviceMs],
    ["engine and viewer", metrics.engineMs],
    ["sky drawn", metrics.skyFrameMs],
    [
      rootMark !== undefined ? "ion and tileset root" : "load",
      rootMark !== undefined ? metrics.tilesetRootMs : undefined,
    ],
    ["first content in the world", metrics.contentInWorldMs],
    ["first frame with content", metrics.firstPixelMs],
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
    stages,
    phases,
    firstTiles: pipeline
      ? Object.fromEntries(
          Object.entries(pipeline).map(([k, v]) => [k, round(v)]),
        )
      : undefined,
    requestLog: resources
      .filter((r) => !MODULE.test(r.name))
      .map((r) => [
        requestLabel(r.name),
        round(r.startTime),
        round(r.responseEnd),
        r.status,
      ]),
  };
}

/**
 * A request as stored: the host and the path, never a query (a token, a
 * key or a signature may ride in one).
 */
export function requestLabel(name) {
  const url = safeUrl(name);
  return url ? `${url.host}${url.pathname}` : "(unparsed)";
}

/** The median of the finite values (lower of the two middles). */
function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[(sorted.length - 1) >> 1] : undefined;
}

/**
 * The verdict in words for a set of first-pixel loads of one scenario:
 * where the median first pixel went, the largest stages first. Values are
 * never in the words (they stay in the run's record); the stages are named
 * and ranked by their median share.
 * `loads` is `analyzeFirstPixel`'s results.
 */
export function largestCosts(loads, count = 5) {
  const ids = [...new Set(loads.flatMap((l) => l.stages.map((s) => s.id)))];
  return ids
    .map((id) => {
      const mine = loads.flatMap((l) => l.stages.filter((s) => s.id === id));
      return {
        id,
        name: mine[0].name,
        ms: median(mine.map((s) => s.ms)),
        loads: mine.length,
      };
    })
    .filter((s) => s.id !== "frame" && s.ms !== undefined)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, count);
}
