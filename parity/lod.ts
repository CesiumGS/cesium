import {
  Ellipsoid,
  Engine,
  OffscreenTarget,
  type Tileset3D,
  fromDegrees,
  resolveITwinIModel,
  type TilesetOptions,
  type View,
} from "../packages/core/src/index.ts";
import { resolveIonAsset } from "../packages/ion/src/index.ts";
import type { Harness } from "../lab/harness.ts";
import { createGpuFlip, type GpuFlip } from "./flipGpu.ts";
import {
  DEFAULT_ION_TOKEN,
  EVALUATION_TOKEN_MISSING,
  requireToken,
} from "../bench/suite/ionToken.ts";
import { itwinShareKey } from "../bench/suite/shareKeys.ts";

/**
 * FLIP on the GPU: the JS version took about 0.3 s per comparison on the
 * main thread, stalling the very loading it sampled every 500 ms.
 */
let gpuFlip: Promise<GpuFlip> | undefined;
const flip = async (
  reference: Uint8ClampedArray,
  test: Uint8ClampedArray,
  width: number,
  height: number,
) => {
  gpuFlip ??= createGpuFlip();
  return (await gpuFlip).flip(reference, test, width, height);
};

/**
 * L1′ (docs/design/parity.md): `Budgeted` vs `Stepwise` over camera moves. For each move and
 * policy, a fresh tileset settles at the start camera, then the camera moves;
 * from the move until settled we record requests, GPU bytes, time, and image
 * error (FLIP) at 250 ms, 1 s and settled against a fully refined reference
 * at the end camera.
 *
 * `runLodReference()` renders the references (it also warms the HTTP cache
 * equally for every policy); the runner may then throttle the network before
 * `runLod()`, which measures.
 */

const TEMPLATE = `
<h1>Tile selection L1′: Budgeted vs Stepwise</h1>
<p>
  One camera move per policy: settle far, jump close. Requests, GPU bytes
  and time from the jump until settled, and FLIP against a fully refined
  reference (SSE 2) at 250 ms, 1 s and settled. Lower is better everywhere.
  ?asset=&lt;ion id&gt;&amp;at=lon,lat for real data.
</p>
<div class="status">Run to measure every policy over each camera move.</div>
<table data-id="results"></table>`;

/** Where the page is mounted, and its options (harness `mount`). */
let root: HTMLElement;
let params = new URLSearchParams();
const $ = <T extends Element = HTMLElement>(id: string) =>
  root.querySelector<T>(`[data-id="${id}"]`)!;

/**
 * FLIP samples while loading. 500 ms while FLIP ran in JS; moves that
 * settle in under a second got one or two samples, so whether a policy
 * had converged at 500 ms decided its average (r37).
 */
const SAMPLE_MS = 100;
// ?size=WxH (with ?flip=0): the view as an application's would be.
const [WIDTH, HEIGHT] = (
  new URLSearchParams(location.search).get("size") ?? "480x270"
)
  .split("x")
  .map(Number) as [number, number];
const deg = Math.PI / 180;

interface Policy {
  /** For ?policies= (e.g. stepwise,adaptive: the exit check's pair). */
  id: string;
  label: string;
  options: TilesetOptions;
}

const POLICIES: Policy[] = [
  {
    id: "stepwise",
    label: "Stepwise (1.x, 18 requests)",
    options: { policy: "stepwise", maximumRequests: 18 },
  },
  {
    id: "budgeted-18",
    label: "Budgeted, 18 requests",
    options: { policy: "budgeted", maximumRequests: 18 },
  },
  {
    id: "budgeted-4",
    label: "Budgeted, 4 requests",
    options: { policy: "budgeted", maximumRequests: 4 },
  },
  {
    id: "adaptive",
    label: "Budgeted, adaptive",
    options: { policy: "budgeted" },
  },
  {
    id: "budgeted-64",
    label: "Budgeted, 64 requests",
    options: { policy: "budgeted", maximumRequests: 64 },
  },
];

/** 1.x's public default ion token (Sandcastle's sample assets). */

type Place = (view: View) => void;

/** The policy the page measures: where `Tileset3D` keeps it. */
type TilesetPolicy = Tileset3D["state"]["policy"];

/**
 * The page can't measure without the tileset's selection policy, so a missing
 * one stops the whole run with this error, instead of failing one row at a
 * time partway through (CS-568).
 */
class PolicyNotFound extends Error {
  constructor() {
    super(
      "lod: the tileset has no selection policy at tileset.state.policy; " +
        "the page reads it where Tileset3D keeps it, so it needs updating",
    );
    this.name = "PolicyNotFound";
  }
}

/** `tileset.state.policy`, or a `PolicyNotFound` when it isn't there. */
function selectionPolicy(tileset: Tileset3D): TilesetPolicy {
  // Widened on purpose: the type promises both, and this checks the object.
  const state: { policy?: TilesetPolicy } | undefined = tileset.state;
  const policy = state?.policy;
  if (policy === undefined || policy === null) {
    throw new PolicyNotFound();
  }
  return policy;
}

interface Scenario {
  name: string;
  start: Place;
  end: Place;
}

interface Row {
  scenario: string;
  policy: string;
  status: string;
  requests?: number;
  megabytes?: number;
  settleMs?: number;
  flip250?: number;
  flip1000?: number;
  /**
   * Mean FLIP over the same horizon for every policy in a move (the slowest
   * settle), each held at its settled image once done: how good it looked
   * over the same N seconds.
   */
  flipAverage?: number;
  /** FLIP every `SAMPLE_MS` until settled, for the common-horizon average. */
  trace?: number[];
  /**
   * The same against the target: the image every policy converges to
   * (`Stepwise` settled at the default SSE). The fully refined reference
   * rewards lingering on finer or coarser content that happens to look
   * more like SSE 2 than the target does: zooming out, the finer content
   * still drawn; design models whose SSE-16 tiles drop elements.
   */
  traceTarget?: number[];
  flipAverageTarget?: number;
  flipSettledTarget?: number;
  flipSettled?: number;
  selected?: number;
  /** Requests and MB by purpose over the move (`Budgeted`'s bands). */
  purposes?: Record<string, { requests: number; megabytes: number }>;
  /**
   * With `?shadows=1`: ms from the view settling until the loop could
   * sleep (`needsFrames` false, no caster loading), and the resident bytes
   * by class, caster tiles drawn only by cascades, the caster scale and the
   * casters' target share at that point.
   */
  sleepMs?: number;
  residentMb?: number;
  casterMb?: number;
  coldMb?: number;
  casters?: number;
  casterScale?: number;
  /** With `?shadows=1`: p95 per tick of the caster walks and the whole update, ms. */
  casterWalkP95Ms?: number;
  updateP95Ms?: number;
  loadedTiles?: number;
}

const frame = () => new Promise((resolve) => setTimeout(resolve, 16));

interface Source {
  label: string;
  url: string;
  /** Where the moves look. */
  center: Float64Array;
  headers?: Record<string, string>;
  scenarios: Scenario[];
}

let sourcePromise: Promise<Source> | undefined;
let enginePromise: Promise<Engine> | undefined;
const references = new Map<string, Uint8ClampedArray>();
const targets = new Map<string, Uint8ClampedArray>();

function engine(): Promise<Engine> {
  enginePromise ??= Engine.create();
  return enginePromise;
}

/** The tileset and its moves: around ?at=lon,lat, else the root volume. */
function source(): Promise<Source> {
  sourcePromise ??= (async () => {
    const asset = params.get("asset");
    const imodel = params.get("imodel");
    const at = params.get("at")?.split(",").map(Number);
    let url = new URL(
      "/specs-data/Cesium3DTiles/Tilesets/TilesetUniform/tileset.json",
      location.href,
    ).href;
    let headers: Record<string, string> | undefined;
    let label = "TilesetUniform";
    if (asset) {
      // ?token=default: 1.x's public token, for Cesium's sample assets.
      const evaluation = params.get("token") === "default";
      if (evaluation && EVALUATION_TOKEN_MISSING) {
        throw new Error(`This LOD check: ${EVALUATION_TOKEN_MISSING}`);
      }
      const resolved = await resolveIonAsset(Number(asset), {
        accessToken: evaluation
          ? DEFAULT_ION_TOKEN
          : requireToken("This LOD check"),
      });
      url = resolved.url;
      headers = resolved.headers;
      label = "ion asset";
    } else if (imodel) {
      url = (
        await resolveITwinIModel(imodel, {
          shareKey: itwinShareKey(),
        })
      ).url;
      label = "iModel";
    }
    const e = await engine();
    const world = e.createWorld({ maxDraws: 64 });
    const probe = await e.addTileset(world, url, headers ? { headers } : {});
    const sphere = probe.root.volume.sphere;
    e.removeTileset(probe);
    e.removeWorld(world);
    const center = at
      ? Ellipsoid.WGS84.cartographicToCartesian(
          fromDegrees(at[0]!, at[1]!, 0),
          new Float64Array(3),
        )
      : sphere.center;
    const far = at ? 6000 : sphere.radius * 2.5;
    const close =
      Number(params.get("close")) || (at ? 450 : sphere.radius * 0.3);
    // A second spot ~600 m east (or 0.3 radii) for the pan.
    const east = at
      ? Ellipsoid.WGS84.cartographicToCartesian(
          fromDegrees(
            at[0]! + 600 / (111320 * Math.cos(at[1]! * deg)),
            at[1]!,
            0,
          ),
          new Float64Array(3),
        )
      : Float64Array.from(center);
    if (!at) {
      east[0] = east[0]! + sphere.radius * 0.3;
    }
    const look =
      (target: Float64Array, pitch: number, range: number): Place =>
      (view) =>
        view.camera.lookAt(target, 30 * deg, pitch * deg, range);
    const only = params.get("scenarios")?.split(",");
    return {
      label,
      url,
      center: Float64Array.from(center),
      ...(headers ? { headers } : {}),
      scenarios: [
        {
          name: "jump in",
          start: look(center, -35, far),
          end: look(center, -20, close),
        },
        {
          name: "zoom out",
          start: look(center, -20, close),
          end: look(center, -35, far),
        },
        {
          name: "pan",
          start: look(center, -20, close),
          end: look(east, -20, close),
        },
      ].filter((sc) => !only || only.includes(sc.name)),
    };
  })();
  return sourcePromise;
}

interface Measurement {
  image: Uint8ClampedArray;
  requests: number;
  megabytes: number;
  settleMs: number;
  flips: Record<number, number>;
  /** FLIP every `SAMPLE_MS` from the move until settled. */
  trace: number[];
  /** The same against the target, when given. */
  traceTarget: number[];
  selected: number;
  purposes: Record<string, { requests: number; megabytes: number }>;
  sleepMs?: number;
  residentMb?: number;
  casterMb?: number;
  coldMb?: number;
  casters?: number;
  casterScale?: number;
  casterWalkP95Ms?: number;
  updateP95Ms?: number;
  loadedTiles?: number;
}

/** The 95th percentile. */
function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.95)] ?? 0;
}

async function measure(
  options: TilesetOptions,
  scenario: Scenario,
  reference?: Uint8ClampedArray,
  goal?: Uint8ClampedArray,
): Promise<Measurement> {
  const e = await engine();
  const s = await source();
  const world = e.createWorld({
    maxDraws: 1 << 16,
    vertexBytes: 512 << 20,
    indexBytes: 256 << 20,
  });
  const target = new OffscreenTarget(WIDTH, HEIGHT);
  const view = e.addView({
    target,
    world,
    background: "color",
    clearColor: [0, 0, 0],
    // ?shadows=1: the sun's shadows, and off-screen casters with them;
    // ?casters=0 turns those off (`casterErrorScale` 0) for the comparison.
    ...(params.get("shadows") === "1" ? { shadows: true } : {}),
  });
  view.camera.near = 1;
  // ?sun=<elevation degrees>: the sun behind the camera (azimuth 210 degrees,
  // the moves' heading of 30), so what casts into view is off screen.
  const sun = params.get("sun");
  if (sun) {
    const up = Ellipsoid.WGS84.geodeticSurfaceNormal(
      s.center,
      new Float64Array(3),
    )!;
    const east = Float64Array.of(-up[1]!, up[0]!, 0);
    const length = Math.hypot(east[0]!, east[1]!);
    east[0] = east[0]! / length;
    east[1] = east[1]! / length;
    const north = Float64Array.of(
      up[1]! * east[2]! - up[2]! * east[1]!,
      up[2]! * east[0]! - up[0]! * east[2]!,
      up[0]! * east[1]! - up[1]! * east[0]!,
    );
    const elevation = Number(sun) * deg;
    const azimuth = 210 * deg;
    e.sunDirection = [0, 1, 2].map(
      (k) =>
        Math.sin(elevation) * up[k]! +
        Math.cos(elevation) *
          (Math.sin(azimuth) * east[k]! + Math.cos(azimuth) * north[k]!),
    );
  }
  const tileset = await e.addTileset(world, s.url, {
    ...(s.headers ? { headers: s.headers } : {}),
    cacheBytes: Number(params.get("cache") ?? 4 * 1024 * 1024 * 1024),
    ...options,
    ...(params.get("casters") === "0" ? { casterErrorScale: 0 } : {}),
  });
  const id = Math.log2(e.viewBit(view));
  // What selecting casters costs: the walks in a tick, and the whole update.
  const walkMs: number[] = [];
  const updateMs: number[] = [];
  let walked = 0;
  const update = tileset.update.bind(tileset);
  tileset.update = (views) => {
    const t = performance.now();
    walked = 0;
    update(views);
    updateMs.push(performance.now() - t);
    walkMs.push(walked);
  };
  // The tileset's own: `selection` is a proxy that counts any write as a change.
  const policy = selectionPolicy(tileset);
  if (policy.selectCasters) {
    const walk = policy.selectCasters.bind(policy);
    policy.selectCasters = (...args) => {
      const t = performance.now();
      const found = walk(...args);
      walked += performance.now() - t;
      return found;
    };
  }
  try {
    const settle = async (maxMs = 180000) => {
      const start = performance.now();
      let previous = "";
      let stable = 0;
      while (stable < 5) {
        e.renderFrame();
        await frame();
        const now = (tileset.lastSelected.get(id) ?? [])
          .map((t) => t.headerKey)
          .sort()
          .join("#");
        stable = tileset.idle && now === previous ? stable + 1 : 0;
        previous = now;
        if (performance.now() - start > maxMs) {
          throw new Error("did not settle");
        }
      }
      return performance.now() - start;
    };
    scenario.start(view);
    await settle();
    walkMs.length = updateMs.length = 0;
    const requests0 = tileset.stats.requestsTotal;
    const bytes0 = tileset.stats.bytesTotal;
    const purposes0 = structuredClone(tileset.stats.purposes);
    scenario.end(view);
    // From the move until settled: FLIP at fixed marks, and every SAMPLE_MS
    // for the average (how good the image was while loading, which fixed
    // marks miss on slow networks).
    const start = performance.now();
    const flips: Record<number, number> = {};
    const marks = [250, 1000];
    const samples: number[] = [];
    const goalSamples: number[] = [];
    let nextSample = SAMPLE_MS;
    let previous = "";
    let stable = 0;
    while (stable < 5) {
      e.renderFrame();
      await frame();
      const t = performance.now() - start;
      if (reference && (t >= marks[0]! || t >= nextSample)) {
        const image = await target.read();
        const error = (await flip(reference, image, WIDTH, HEIGHT)).mean;
        while (marks.length > 0 && t >= marks[0]!) {
          flips[marks.shift()!] = error;
        }
        if (t >= nextSample) {
          samples.push(error);
          if (goal) {
            goalSamples.push((await flip(goal, image, WIDTH, HEIGHT)).mean);
          }
          nextSample += SAMPLE_MS;
        }
      }
      const now = (tileset.lastSelected.get(id) ?? [])
        .map((t) => t.headerKey)
        .sort()
        .join("#");
      stable = tileset.idle && now === previous ? stable + 1 : 0;
      previous = now;
      if (t > 600000) {
        throw new Error("did not settle");
      }
    }
    const settleMs = performance.now() - start;
    // With shadows: how long until the loop could sleep (casters finish).
    let sleepMs: number | undefined;
    if (params.get("shadows") === "1") {
      const sleepStart = performance.now();
      while (
        (tileset.needsFrames || !tileset.casterIdle) &&
        performance.now() - sleepStart < 120000
      ) {
        e.renderFrame();
        await frame();
      }
      sleepMs = performance.now() - sleepStart;
    }
    e.renderFrame();
    const image = await target.read();
    if (reference) {
      const settled = (await flip(reference, image, WIDTH, HEIGHT)).mean;
      for (const at of marks) {
        flips[at] = settled; // settled before this mark
      }
    }
    return {
      image,
      requests: tileset.stats.requestsTotal - requests0,
      megabytes: (tileset.stats.bytesTotal - bytes0) / 1048576,
      settleMs,
      flips,
      trace: samples,
      traceTarget: goalSamples,
      selected: tileset.stats.selected.get(id) ?? 0,
      ...(sleepMs === undefined
        ? {}
        : {
            sleepMs,
            residentMb: tileset.stats.bytes / 1048576,
            casterMb: tileset.stats.casterBytes / 1048576,
            coldMb: tileset.stats.coldBytes / 1048576,
            casters: tileset.stats.casters,
            casterScale: tileset.stats.casterScale,
            casterWalkP95Ms: p95(walkMs),
            updateP95Ms: p95(updateMs),
            loadedTiles: tileset.stats.loaded,
          }),
      purposes: Object.fromEntries(
        Object.entries(tileset.stats.purposes)
          .map(([k, v]) => [
            k,
            {
              requests:
                v.requests - purposes0[k as keyof typeof purposes0].requests,
              megabytes:
                (v.bytes - purposes0[k as keyof typeof purposes0].bytes) /
                1048576,
            },
          ])
          .filter(([, v]) => (v as { requests: number }).requests > 0),
      ),
    };
  } finally {
    e.removeView(view);
    e.removeTileset(tileset);
    e.removeWorld(world);
  }
}

/**
 * Fully refined images (SSE 2) at every scenario's end camera, and the
 * targets (`Stepwise` at the default SSE, what every policy settles to).
 */
async function runLodReference(): Promise<number> {
  const s = await source();
  for (const scenario of s.scenarios) {
    if (!references.has(scenario.name)) {
      root.querySelector(".status")!.textContent =
        `reference: ${scenario.name}…`;
      const r = await measure(
        { policy: "stepwise", maximumScreenSpaceError: 2 },
        scenario,
      );
      references.set(scenario.name, r.image);
      const t = await measure({ policy: "stepwise" }, scenario);
      targets.set(scenario.name, t.image);
    }
  }
  return references.size;
}

async function runLod(): Promise<Row[]> {
  const status = root.querySelector(".status")!;
  const rows: Row[] = [];
  const s = await source();
  root.querySelector("h1")!.textContent += ` (${s.label})`;
  // ?flip=0: settle and bytes alone, without the reference images' cost.
  const noFlip = params.get("flip") === "0";
  if (!noFlip) {
    await runLodReference();
  }
  const only = params.get("policies")?.split(",");
  const policies = POLICIES.filter((p) => !only || only.includes(p.id));
  for (const scenario of s.scenarios) {
    const reference = references.get(scenario.name);
    const goal = targets.get(scenario.name);
    for (const policy of policies) {
      status.textContent = `${scenario.name}: ${policy.label}…`;
      try {
        const r = await measure(policy.options, scenario, reference, goal);
        rows.push({
          scenario: scenario.name,
          policy: policy.label,
          status: "ok",
          requests: r.requests,
          megabytes: r.megabytes,
          settleMs: r.settleMs,
          flip250: r.flips[250],
          flip1000: r.flips[1000],
          trace: r.trace,
          traceTarget: r.traceTarget,
          ...(reference && goal
            ? {
                flipSettled: (await flip(reference, r.image, WIDTH, HEIGHT))
                  .mean,
                flipSettledTarget: (await flip(goal, r.image, WIDTH, HEIGHT))
                  .mean,
              }
            : {}),
          selected: r.selected,
          purposes: r.purposes,
          ...(r.sleepMs === undefined
            ? {}
            : {
                sleepMs: r.sleepMs,
                residentMb: r.residentMb!,
                casterMb: r.casterMb!,
                coldMb: r.coldMb!,
                casters: r.casters!,
                casterScale: r.casterScale!,
                casterWalkP95Ms: r.casterWalkP95Ms!,
                updateP95Ms: r.updateP95Ms!,
                loadedTiles: r.loadedTiles!,
              }),
        });
      } catch (error) {
        if (error instanceof PolicyNotFound) {
          throw error;
        }
        rows.push({
          scenario: scenario.name,
          policy: policy.label,
          status: `error: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
      renderTable(rows);
    }
    // Common horizon: the slowest settle in this move; each policy holds its
    // settled image after it settles.
    const done = rows.filter(
      (r) =>
        r.scenario === scenario.name && r.trace && r.flipSettled !== undefined,
    );
    const horizon = Math.max(0, ...done.map((r) => r.trace!.length));
    for (const r of done) {
      let sum = 0;
      let sumTarget = 0;
      for (let i = 0; i < horizon; i++) {
        sum += r.trace![i] ?? r.flipSettled!;
        sumTarget += r.traceTarget?.[i] ?? r.flipSettledTarget!;
      }
      r.flipAverage = horizon > 0 ? sum / horizon : r.flipSettled!;
      r.flipAverageTarget =
        horizon > 0 ? sumTarget / horizon : r.flipSettledTarget!;
      delete r.trace;
      delete r.traceTarget;
    }
    renderTable(rows);
  }
  status.textContent = "done";
  return rows;
}

function renderTable(rows: Row[]): void {
  const n = (v: number | undefined, d = 3) =>
    v === undefined ? "" : v.toFixed(d);
  $("results").innerHTML =
    `<tr><th>move</th><th>policy</th><th>status</th><th>requests</th><th>MB uploaded</th><th>settle ms</th>` +
    `<th>FLIP @250 ms</th><th>FLIP @1 s</th><th>FLIP avg</th><th>FLIP settled</th><th>selected</th></tr>${rows
      .map(
        (r) =>
          `<tr><td>${r.scenario}</td><td>${r.policy}</td><td>${r.status}</td><td>${r.requests ?? ""}</td><td>${n(r.megabytes, 1)}</td>` +
          `<td>${n(r.settleMs, 0)}</td><td>${n(r.flip250)}</td><td>${n(r.flip1000)}</td><td>${n(r.flipAverage)}</td><td>${n(r.flipSettled)}</td><td>${r.selected ?? ""}</td></tr>`,
      )
      .join("")}`;
}

export const harness: Harness = {
  mount(element, options) {
    root = element;
    params = options;
    root.innerHTML = TEMPLATE;
    return {
      run: runLod,
      entries: { runLodReference },
      dispose() {
        // The source depends on the options; the engine and references
        // are kept only while mounted.
        const engine = enginePromise;
        enginePromise = undefined;
        sourcePromise = undefined;
        references.clear();
        targets.clear();
        engine?.then((e) => e.destroy()).catch(() => {});
      },
    };
  },
};
