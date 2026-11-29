/**
 * `Inspectable` for a 2.0 engine, from its public statistics: frame
 * timing, the tilesets' streaming and content pipeline, and the world's GPU
 * pools.
 */
import { parseAlpha } from "./urlAlpha.ts";
import { gpuOf } from "@cesium/core/gpu";
import { problemLists, profileSnapshot } from "./inspectProfile.ts";
import { SlicePool } from "@cesium/core/internal";
import {
  TICK_REASONS,
  modelUsage,
  type ContentSummary,
  type DebugView,
  type LodTransitions,
  type Engine,
  type RequestPurpose,
  type Tileset3D,
  type View,
  type World,
} from "@cesium/core";
import type {
  ContentMix,
  Inspectable,
  InspectorSnapshot,
  Recordable,
  MemoryRow,
  StagePercentiles,
} from "./inspectable.ts";

/** Request purposes in the inspector's order, with their labels. */
const PURPOSE_LABELS: Record<RequestPurpose, string> = {
  base: "Base",
  intermediate: "Intermediate",
  view: "View",
  caster: "Shadow casters",
  prefetch: "Prefetch",
  sample: "Height samples",
};

/** A single model loaded without a tileset: its load, end to end. */
export interface ModelLoad {
  summary: ContentSummary;
  networkMs: number;
  decodeMs: number;
  uploadMs: number;
}

export interface EngineSnapshotOptions {
  /** The tilesets to report (terrain included), read on every snapshot. */
  tilesets: () => readonly Tileset3D[];
  /** Named views, for tiles drawn per view (when there are several). */
  views?: () => ReadonlyArray<readonly [string, View]>;
  /** The world whose GPU pools to report (default: the first tileset's). */
  world?: World;
  canvas?: HTMLCanvasElement;
  /** When loading began (`performance.now()`), for the load timeline. */
  loadStartedAt?: number;
  /** When the content's endpoint resolved (ion), within the load. */
  resolvedAt?: number;
  /** A model loaded on its own, when there is no tileset. */
  model?: () => ModelLoad | undefined;
  /** Frame timing measured by the host instead of the engine's own. */
  frame?: () => InspectorSnapshot["frame"];
}

export interface EngineInspectOptions extends EngineSnapshotOptions {
  name: string;
  color?: string;
}

export function inspectEngine(
  engine: Engine,
  options: EngineInspectOptions,
): Inspectable {
  const record = import.meta.env.DEV ? recordable(engine, options) : undefined;
  if (import.meta.env.DEV) {
    debugHandle(engine, options);
  }
  return {
    name: options.name,
    ...(options.color ? { color: options.color } : {}),
    snapshot: () => {
      // The inspector is on: count the GPU work between frames (once).
      engine.trackGpuWork();
      return engineSnapshot(engine, options);
    },
    ticks: (listener) => {
      let rendered = engine.stats.framesRendered;
      let gpuSamples = engine.gpuSample.samples;
      return engine.onAfterTick(() => {
        const s = engine.stats;
        const rendering = s.framesRendered !== rendered;
        rendered = s.framesRendered;
        listener({
          kind: "tick",
          tick: s.tick,
          rendering,
          why: TICK_REASONS.filter((_, i) => (s.tickReasons & (1 << i)) !== 0),
          cpuMs: s.lastCpuMs,
        });
        const gpu = engine.gpuSample;
        if (gpu.samples !== gpuSamples) {
          gpuSamples = gpu.samples;
          listener({
            kind: "gpu",
            tick: gpu.tick,
            ms: gpu.ms,
            passes: Object.entries(gpu.passes),
            intervalMs: gpu.intervalMs,
            inFrameUntimedMs: gpu.inFrameUntimedMs,
            betweenFramesMs: gpu.betweenFramesMs,
          });
        }
      });
    },
    ...(record ? { record } : {}),
  };
}

/** The dev handle's entry for one engine (`globalThis.__cesium`). */
interface DebugEntry {
  engine: Engine | undefined;
  tilesets: readonly Tileset3D[];
}

/**
 * Development only: `globalThis.__cesium` reaches the page's engines from a
 * console or a coding agent's script, for reading numbers the inspector
 * doesn't show. `__cesium.engine` and `__cesium.tilesets` are the latest
 * engine inspected; `__cesium.engines[name]` each by its inspector name.
 * Held weakly, so a page that drops an engine lets it go. Not in builds.
 */
function debugHandle(engine: Engine, options: EngineInspectOptions): void {
  const ref = new WeakRef(engine);
  const entry: DebugEntry = {
    get engine() {
      return ref.deref();
    },
    get tilesets() {
      return ref.deref() ? options.tilesets() : [];
    },
  };
  const g = globalThis as {
    __cesium?: DebugEntry & { engines: Record<string, DebugEntry> };
  };
  const handle = (g.__cesium ??= {
    engines: {} as Record<string, DebugEntry>,
    get engine() {
      return latest?.engine;
    },
    get tilesets() {
      return latest?.tilesets ?? [];
    },
  });
  handle.engines[options.name] = entry;
  latest = entry;
}
let latest: DebugEntry | undefined;

/**
 * `&lod=pop` or `&lod=smooth` in a page's URL (`View.lodTransitions`): the
 * setting it names, or none for an absent or unknown value (the old name
 * "morph" is gone, with no alias).
 */
export function lodSetting(value: string | null): LodTransitions | undefined {
  return value === "pop" || value === "smooth" ? value : undefined;
}

/** One recorder per engine, made on first use so a page that never records loads none of it. */
const recordables = new WeakMap<Engine, Recordable>();

/**
 * Development only. The recorder module loads when recording starts: at once
 * when the URL says `record` (`#/examples/x?scene=y&record&frames=every:10`),
 * else from the inspector's toggle.
 */
function recordable(
  engine: Engine,
  options: EngineSnapshotOptions,
): Recordable {
  const existing = recordables.get(engine);
  if (existing) {
    return existing;
  }
  let recording: Omit<Recordable, "active"> | undefined;
  let active = false;
  let pendingFrame = false;
  const load = async (frames?: string) => {
    const { createRecorder } = await import("./recorder.ts");
    recording ??= createRecorder(engine, options, { frames });
    if (active) {
      recording.start();
      if (pendingFrame) {
        recording.captureNext();
      }
    }
    pendingFrame = false;
  };
  // No location outside a page (Node tests): no URL switches.
  const params = new URLSearchParams(
    typeof location === "undefined"
      ? ""
      : `${location.search.slice(1)}&${location.hash.split("?")[1] ?? ""}`,
  );
  const r: Recordable = {
    get active() {
      return active;
    },
    start() {
      active = true;
      void load(params.get("frames") ?? undefined);
    },
    stop() {
      active = false;
      recording?.stop();
    },
    captureNext() {
      if (recording) {
        recording.captureNext();
      } else {
        pendingFrame = true;
      }
    },
    status: () => recording?.status() ?? { rows: 0, frames: 0 },
  };
  recordables.set(engine, r);
  if (params.has("record") && params.get("record") !== "0") {
    r.start();
  }
  // `&debug=level` (or tiles, error, state, stretch, skirts) turns a debug view on
  // in every view the engine has now, for diagnosis without a UI.
  // `&lod=pop` or `&lod=smooth` sets how levels of detail change on screen (A/B checks).
  const lod = lodSetting(params.get("lod"));
  if (lod) {
    for (const view of engine.views) {
      view.lodTransitions = lod;
    }
  }
  // `&occlusionCull=off` culls draws by the frustum alone (A/B checks of
  // `Engine.occlusionCulling`); tile selection's occlusion feedback stays.
  const occlusionCull = params.get("occlusionCull");
  if (occlusionCull === "off") {
    engine.occlusionCulling = "off";
  } else if (occlusionCull === "on") {
    engine.occlusionCulling = "on";
  }
  // `&coarsen=off` keeps hidden tiles' refinement however long they stay
  // hidden (A/B checks of `OcclusionFeedback.coarsen`).
  if (params.get("coarsen") === "off") {
    for (const view of engine.views) {
      view.occlusionState.coarsen = false;
    }
  }
  // `&alpha=<0..1>` sets the error exponent (`View.lodExponent`).
  const alpha = parseAlpha(params.get("alpha"));
  if (alpha !== undefined) {
    for (const view of engine.views) {
      view.lodExponent = alpha;
    }
  }
  const debug = params.get("debug");
  if (debug && URL_DEBUG_VIEWS.has(debug)) {
    for (const view of engine.views) {
      view.debug = debug as DebugView;
    }
  }
  if (params.get("probe") === "sse") {
    void import("./sseProbe.ts").then((m) =>
      m.startSseProbe(engine, options.tilesets),
    );
  }
  return r;
}

/** The debug views `&debug=` may name (`View.debug`). */
const URL_DEBUG_VIEWS: ReadonlySet<string> = new Set<DebugView>([
  "level",
  "tiles",
  "error",
  "state",
  "stretch",
  "skirts",
  "cascade",
]);

/** What occlusion culling left undrawn, when some view culls by occlusion. */
function hiddenByOcclusion(engine: Engine): {
  hiddenByOcclusion?: { draws: number; triangles: number };
} {
  const { views, draws, triangles } = engine.occlusionCullStats;
  return views > 0 ? { hiddenByOcclusion: { draws, triangles } } : {};
}

/** One snapshot of a 2.0 engine (for hosts that build their own `Inspectable`). */
export function engineSnapshot(
  engine: Engine,
  options: EngineSnapshotOptions,
): InspectorSnapshot {
  const tilesets = options.tilesets();
  const s = engine.stats;
  const out: InspectorSnapshot = {
    state: tilesets.some((t) => t.freezeSelection)
      ? "paused"
      : tilesets.every((t) => t.idle)
        ? "settled"
        : "loading",
    frame: options.frame?.() ?? {
      cpuMs: s.cpuMs,
      triangles: s.triangles,
      trianglesPerPixel: s.trianglesPerPixel,
      geometry: Object.entries(s.geometry).map(([kind, k]) => ({
        kind,
        ...k,
      })),
      raysCast: s.raysCast,
      ...hiddenByOcclusion(engine),
      ...(s.work ? { work: s.work } : {}),
      ...(Number.isNaN(s.gpuMs)
        ? {}
        : {
            gpuMs: s.gpuMs,
            ...(Number.isNaN(s.gpuSpanMs) ? {} : { gpuSpanMs: s.gpuSpanMs }),
            ...(Number.isNaN(s.gpuWallMs) ? {} : { gpuWallMs: s.gpuWallMs }),
            ...(Number.isNaN(s.gpuInFrameUntimedMs)
              ? {}
              : { gpuInFrameUntimedMs: s.gpuInFrameUntimedMs }),
            ...(Number.isNaN(s.gpuBetweenFramesMs)
              ? {}
              : { gpuBetweenFramesMs: s.gpuBetweenFramesMs }),
            ...(Number.isNaN(s.gpuIntervalMs)
              ? {}
              : { gpuIntervalMs: s.gpuIntervalMs }),
            // Passes that stopped running fade to 0: not shown.
            gpuPasses: Object.entries(engine.gpuPasses).filter(
              ([, ms]) => ms >= 0.005,
            ),
          }),
      rendering:
        engine.renderMode === "continuous" ? "continuous" : "on demand",
      framesRendered: s.framesRendered,
      jobs: {
        memory: s.jobs.memory === "shared" ? "shared memory" : "transfer",
        slicing: s.jobs.slicing,
        applyMs: s.jobs.applyMs,
        applied: s.jobs.applied,
        queued: s.jobs.queued,
        running: s.jobs.running,
        waiting: s.jobs.waiting,
      },
    },
  };
  // The look of the first named view (else the engine's first), on this device.
  const [viewName, profiled] = options.views?.()[0] ?? [
    undefined,
    engine.views[0],
  ];
  const effective = profiled?.effective;
  if (profiled && effective) {
    out.profile = profileSnapshot({
      facts: engine.device.facts,
      support: supportOf(profiled),
      effective,
      ...(viewName !== undefined && { view: viewName }),
    });
  }
  // The engine's errors (`Engine.errors`), newest first, with their counts:
  // support notices that warn are warnings, the rest of them notes.
  const lists = problemLists(engine.errors, effective);
  const warnings = [
    ...new Set(tilesets.flatMap((t) => [...t.warnings])),
    ...lists.warnings,
  ];
  if (
    warnings.length > 0 ||
    lists.errors.length > 0 ||
    lists.notes.length > 0
  ) {
    out.problems = { errors: lists.errors, warnings, notes: lists.notes };
  }

  if (tilesets.length > 0) {
    const sum = (f: (t: Tileset3D) => number) =>
      tilesets.reduce((n, t) => n + f(t), 0);
    const widest = tilesets.reduce((a, b) =>
      b.stats.maxInFlight > a.stats.maxInFlight ? b : a,
    );
    const views = options.views?.() ?? [];
    out.tiles = {
      drawn: sum((t) =>
        [...t.stats.selected.values()].reduce((a, b) => a + b, 0),
      ),
      ...(views.length > 1
        ? {
            perView: views.map(
              ([name, v]) =>
                [
                  name,
                  sum(
                    (t) =>
                      t.stats.selected.get(Math.log2(engine.viewBit(v))) ?? 0,
                  ),
                ] as [string, number],
            ),
          }
        : {}),
      known: sum((t) => t.stats.tiles),
      undrawn: sum((t) => t.stats.undrawn),
      loading: sum((t) => t.stats.inFlight),
      window: {
        max: widest.stats.maxInFlight,
        adaptive: widest.stats.adaptive,
        ...(widest.stats.protocol ? { protocol: widest.stats.protocol } : {}),
        canceled: sum((t) => t.stats.canceled),
        uploadQueue: sum((t) => t.stats.uploadQueue),
      },
      cache: {
        bytes: sum((t) => t.stats.bytes),
        budget: Math.max(...tilesets.map((t) => t.stats.budget)),
        overflow: Math.max(...tilesets.map((t) => t.stats.overflow)),
      },
      sse: {
        // Over several tilesets (terrain at 2 px, buildings at 16), the
        // coarsest threshold.
        maximum: Math.max(
          ...tilesets.map((t) => t.selection.maximumScreenSpaceError),
        ),
        adjusted: Math.max(...tilesets.map((t) => t.stats.screenSpaceError)),
        placeholders: sum((t) => t.stats.placeholders),
      },
      received: {
        requests: sum((t) => t.stats.requestsTotal),
        bytes: sum((t) => t.stats.bytesReceived),
      },
      purposes: (Object.keys(PURPOSE_LABELS) as RequestPurpose[])
        .map((p) => ({
          label: PURPOSE_LABELS[p],
          requests: sum((t) => t.stats.purposes[p].requests),
          bytes: sum((t) => t.stats.purposes[p].bytes),
          drawn: sum((t) => t.stats.purposes[p].drawn),
          unused: sum((t) => t.stats.purposes[p].unused),
          canceled: sum((t) => t.stats.purposes[p].canceled),
        }))
        .filter((p, i) => p.requests > 0 || i < 4) // samples when any
        .concat(
          tilesets.some((t) => t.imagery?.stats.requests)
            ? [
                {
                  label: "Imagery",
                  requests: sum((t) => t.imagery?.stats.requests ?? 0),
                  bytes: sum((t) => t.imagery?.stats.bytes ?? 0),
                  drawn: sum((t) => t.imagery?.stats.drawn ?? 0),
                  unused: 0,
                  canceled: sum((t) => t.imagery?.stats.canceled ?? 0),
                },
              ]
            : [],
        ),
      load: loadPhases(tilesets, options),
    };

    // The tileset with the most recent loads speaks for the pipeline.
    const busiest = tilesets
      .map((t) => t.pipeline())
      .reduce((a, b) => (b.samples > a.samples ? b : a));
    const content = emptyMix();
    const formats: Record<string, number> = {};
    for (const t of tilesets) {
      addMix(content, t.resident);
      for (const [f, n] of Object.entries(t.resident.formats)) {
        formats[f] = (formats[f] ?? 0) + n;
      }
    }
    content.formats = Object.entries(formats)
      .filter(([, n]) => n > 0)
      .map(([f, n]) => `${f} ${n}`)
      .join(" · ");
    out.pipeline = {
      samples: busiest.samples,
      stages: busiest.stages as Record<string, StagePercentiles>,
      content,
    };
  } else {
    const model = options.model?.();
    if (model) {
      const one = (ms: number) => ({ p50: ms, p95: ms });
      const content = emptyMix();
      addMix(content, model.summary);
      content.formats = model.summary.format;
      out.pipeline = {
        samples: 1,
        note: "one model",
        stages: {
          network: one(model.networkMs),
          decode: one(model.decodeMs),
          upload: one(model.uploadMs),
        },
        content,
      };
    }
  }

  const world = options.world ?? tilesets[0]?.world;
  // The WebGPU renderer's pools; the WebGL 2 device has none yet (CS-36).
  const targets =
    engine.device.kind === "webgpu" ? engine.renderTargetMemory : undefined;
  if (world && targets) {
    const m = world.memory;
    const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
    const pressure = world.pressure();
    const slabs = m.slabs;
    const allocated = (key: "vertexBytes" | "indexBytes") =>
      slabs.reduce((n, x) => n + x[key], 0);
    const arena = (
      label: string,
      usage: { used: number; capacity: number },
      key: "vertexBytes" | "indexBytes",
    ): MemoryRow => ({
      label,
      unit: "bytes",
      ...usage,
      text: `${mb(usage.used)} of ${mb(usage.capacity)} · ${slabs.length} slab${slabs.length === 1 ? "" : "s"}`,
      detail: `${mb(allocated(key))} allocated in ${slabs.length} slab${slabs.length === 1 ? "" : "s"} of up to ${mb(m.slabBytes)} each; the budget is across slabs.`,
    });
    const slices = SlicePool.usage(world);
    // Model handles: held ones are the application's to release; leaked
    // ones were garbage-collected unreleased and keep their GPU memory.
    const models = modelUsage(world);
    const held = models.filter((x) => !x.released && !x.leaked);
    const leaked = models.filter((x) => x.leaked);
    const modelBytes = models.reduce((n, x) => n + x.bytes, 0);
    const rows: MemoryRow[] = [
      // What streaming answers: past 90% it evicts as over its byte budget.
      {
        label: "Fullest pool",
        unit: "count",
        used: Math.round(pressure.fraction * 1000),
        capacity: 1000,
        text: `${pressure.pool} ${(pressure.fraction * 100).toFixed(1)}%`,
        detail:
          "The pool nearest its ceiling. Past 90% streaming evicts as if over its byte budget.",
      },
      arena("Vertex arena", m.vertexBytes, "vertexBytes"),
      arena("Index arena", m.indexBytes, "indexBytes"),
      { label: "Draw records", unit: "count", ...m.draws },
      { label: "Transforms", unit: "count", ...m.transforms },
      { label: "Instances", unit: "count", ...m.instances },
      {
        label: "Materials",
        unit: "count",
        ...m.materials,
        detail: "Distinct materials: equal ones are shared by content.",
      },
      { label: "Clip blocks", unit: "count", ...m.clipBlocks },
      { label: "Point sets", unit: "count", ...m.pointSets },
      ...(slices ? [imagerySlicesRow(slices)] : []),
      {
        label: "Models",
        unit: "bytes",
        used: modelBytes,
        text: `${models.length} · ${held.length} held${leaked.length ? ` · ${leaked.length} leaked` : ""} · ${mb(modelBytes)}`,
        detail: `Uploaded models (tiles' included) and their GPU bytes. Held: handles not yet released (${held
          .slice(0, 5)
          .map((x) => `${x.name} ×${x.placements}`)
          .join(", ")}${held.length > 5 ? ", …" : ""}).${
          leaked.length
            ? ` Leaked: garbage-collected without release(), their memory kept until the world is destroyed (${leaked
                .slice(0, 5)
                .map((x) => x.name)
                .join(", ")}).`
            : ""
        }`,
      },
      {
        label: "Render targets",
        unit: "bytes",
        used: targets.residentBytes,
        capacity: targets.workingSetBytes + targets.idleBudget,
        text: `${mb(targets.residentBytes)} · idle cap ${mb(targets.idleBudget)}`,
        detail:
          "Resident render targets; unused ones are kept up to the idle cap for reuse.",
      },
      {
        label: "GPU tables",
        unit: "bytes",
        used: m.tableBytes,
        text: mb(m.tableBytes),
        detail:
          "Records, transforms, instances, materials, item lists and indirect arguments, as grown.",
      },
    ];
    out.memory = rows;
  }
  const choice = engine.choice;
  const device = `${choice.renderer === "webgpu" ? "WebGPU" : "WebGL 2"} · ${choice.reason}`;
  const facts = engine.device.facts;
  if (facts.renderer === "webgl2") {
    // The facts the probe read, under WebGL's own names.
    out.gpu = {
      device,
      adapter: (facts.unmasked?.renderer ?? facts.glRenderer).trim(),
      webgl2: {
        version: facts.version,
        ...(facts.angleBackend && { backend: facts.angleBackend }),
        software: facts.software,
        maxTextureSize: facts.limits.maxTextureSize,
        maxArrayTextureLayers: facts.limits.maxArrayTextureLayers,
        maxSamples: facts.limits.maxSamples,
        maxUniformBlockSize: facts.limits.maxUniformBlockSize,
        extensions: facts.extensions.length,
        ...(facts.emulating && { emulating: facts.emulating }),
      },
      views: s.views,
      ...(options.canvas
        ? { canvas: [options.canvas.width, options.canvas.height] }
        : {}),
    };
    return out;
  }
  const gpu = gpuOf(engine);
  const info = gpu.adapter.info;
  const limits = gpu.device.limits;
  out.gpu = {
    device,
    adapter: `${info.vendor} ${info.architecture}`.trim(),
    limits: {
      tier: gpu.limitsTier,
      storageBuffersPerStage: limits.maxStorageBuffersPerShaderStage,
      sampledTexturesPerStage: limits.maxSampledTexturesPerShaderStage,
      bindGroups: limits.maxBindGroups,
      storageBindingBytes: limits.maxStorageBufferBindingSize,
      bufferBytes: limits.maxBufferSize,
      textureArrayLayers: limits.maxTextureArrayLayers,
    },
    views: s.views,
    batches: s.batches,
    renderTargetBytes: targets!.residentBytes,
    ...(options.canvas
      ? { canvas: [options.canvas.width, options.canvas.height] }
      : {}),
  };
  return out;
}

/** The view's support report, or undefined while its renderer has none. */
function supportOf(view: View): View["support"] | undefined {
  try {
    return view.support;
  } catch {
    return undefined;
  }
}

/**
 * The imagery slices' meter: this frame's need against capacity. The
 * slices are a cache, so how many hold imagery reaches capacity within
 * seconds by design; that count is in the text and the tooltip, and the
 * meter (its warning past 90%) follows the need, which is when imagery
 * would start to thrash.
 */
export function imagerySlicesRow(slices: {
  needed: number;
  used: number;
  capacity: number;
  ceiling: number;
  warning?: string;
}): MemoryRow {
  return {
    label: "Imagery slices",
    unit: "count",
    used: slices.needed,
    capacity: slices.capacity,
    text: `${slices.needed} needed of ${slices.capacity} · ${slices.used} cached${slices.warning ? " · stopped growing" : ""}`,
    detail: `Needed: the slices this frame's tiles draw with or wait for. Cached: slices holding imagery, a cache that fills by design and recycles its least recently used. Globe imagery and night lights share one array; it grows with the need, up to ${slices.ceiling} layers.${slices.warning ? ` ${slices.warning}.` : ""}`,
  };
}

/**
 * Resolve, root tileset, to first content, to settled (or still streaming),
 * over the tilesets shown: a hidden one (the globe under photorealistic
 * tiles) draws nothing, so it never settles and the load never ended.
 */
function loadPhases(
  all: readonly Tileset3D[],
  options: EngineSnapshotOptions,
): NonNullable<NonNullable<InspectorSnapshot["tiles"]>["load"]> {
  const shown = all.filter((t) => t.show);
  const tilesets = shown.length > 0 ? shown : all;
  const now = performance.now();
  const start =
    options.loadStartedAt ?? Math.min(...tilesets.map((t) => t.createdAt));
  const root = Math.max(...tilesets.map((t) => t.createdAt));
  const firsts = tilesets
    .map((t) => t.firstContentAt)
    .filter((v): v is number => v !== undefined);
  const first = firsts.length > 0 ? Math.min(...firsts) : undefined;
  const settled = tilesets.every((t) => t.settledAt !== undefined)
    ? Math.max(...tilesets.map((t) => t.settledAt!))
    : undefined;
  const end = settled ?? now;
  const phases: Array<{ label: string; ms: number }> = [];
  if (options.resolvedAt !== undefined) {
    phases.push({ label: "Resolve endpoint", ms: options.resolvedAt - start });
  }
  phases.push(
    {
      label: "Root tileset",
      ms: Math.max(0, root - (options.resolvedAt ?? start)),
    },
    { label: "To first content", ms: Math.max(0, (first ?? end) - root) },
    {
      label: settled !== undefined ? "To settled" : "Streaming",
      ms: first !== undefined ? Math.max(0, end - first) : 0,
    },
  );
  return { phases, settled: settled !== undefined };
}

function emptyMix(): ContentMix {
  return {
    triangles: 0,
    lines: 0,
    points: 0,
    features: 0,
    geometryBytes: 0,
    textureBytes: 0,
    images: {},
  };
}

function addMix(mix: ContentMix, s: Omit<ContentSummary, "format">): void {
  mix.triangles += s.triangles;
  mix.lines += s.lines;
  mix.points += s.points;
  mix.features += s.features;
  mix.geometryBytes += s.geometryBytes;
  mix.textureBytes += s.textureBytes;
  for (const [type, n] of Object.entries(s.images)) {
    mix.images[type] = (mix.images[type] ?? 0) + n;
  }
}
