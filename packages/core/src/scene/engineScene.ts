// An engine's scene data: its views' cameras, tick timing and what tilesets
// select for, whichever renderer draws them. The rasterizer's half is
// `EngineRaster`.
import {
  TRANSITION_SECONDS,
  TransitionClock,
  transitionSeconds,
} from "../streaming/transitions.ts";
import type { Job } from "../io/Jobs.ts";
import { WorkerPool } from "../io/WorkerPool.ts";
import { BACKGROUND_PRIORITY } from "../streaming/Budgeted.ts";
import { Camera } from "./Camera.ts";
import { createAnchorEyes } from "./anchorEyes.ts";
import { createShadowCascades } from "./shadows.ts";
import type { TerrainLoader } from "../globe/TerrainSource.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import type { TerrainTileInfo } from "../globe/quantizedMesh.ts";
import type { World } from "./World.ts";
import type { AnchorHandle } from "./world/types.ts";
import type { SelectionView } from "../streaming/Stepwise.ts";
import { Revisions } from "./revisions.ts";

/**
 * One update's selection inputs, by world and then by anchor (`selectionFor`
 * in tileSelection.ts). The worlds are a list, cleared with the update, not
 * a table keyed by a world (rule 5).
 */
export class UpdateSelections {
  private readonly worlds: World[] = [];
  private readonly byAnchor: Map<AnchorHandle, SelectionView[]>[] = [];

  /** The world's inputs by anchor, when this update made any. */
  get(world: World): Map<AnchorHandle, SelectionView[]> | undefined {
    const index = this.worlds.indexOf(world);
    return index >= 0 ? this.byAnchor[index] : undefined;
  }

  set(world: World, byAnchor: Map<AnchorHandle, SelectionView[]>): this {
    const index = this.worlds.indexOf(world);
    if (index >= 0) {
      this.byAnchor[index] = byAnchor;
    } else {
      this.worlds.push(world);
      this.byAnchor.push(byAnchor);
    }
    return this;
  }

  /** The update ended (or begins): nothing of it is kept. */
  clear(): void {
    this.worlds.length = 0;
    this.byAnchor.length = 0;
  }
}

/** One per engine, made once with it, and filled by its constructor. */
export class EngineScene {
  readonly workers = new WorkerPool();
  /** Aborted by `Engine.destroy`: cancels every one-off load (`backgroundLoad`). */
  readonly loads = new AbortController();

  /**
   * A one-off load on the content workers that no visible
   * content waits on (CS-88): jobs (`Jobs`) at `BACKGROUND_PRIORITY`,
   * canceled when `signal` aborts or the engine is destroyed (the promise
   * then rejects with an AbortError). The glare kernel is one CPU job. A
   * star map or a sky pack is two: its fetch as an io job, which never
   * holds a CPU slot while it waits on the network (a stalled one blocks no
   * visible job), then its decode as a CPU job that runs after it, queued
   * below visible content.
   */
  backgroundLoad<T>(
    kind: "glareKernel" | "stars" | "skyPack",
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    if (this.loads.signal.aborted) {
      // Nothing loads for an engine that has ended (CS-88's note).
      return Promise.reject(
        new Error(`backgroundLoad: the engine is disposed (${kind}).`),
      );
    }
    const workers = this.workers;
    const common = {
      priority: BACKGROUND_PRIORITY,
      signal: signal
        ? AbortSignal.any([signal, this.loads.signal])
        : this.loads.signal,
    };
    if (kind === "glareKernel") {
      return workers.submit<T>({ type: kind, payload, ...common }).promise;
    }
    const fetched = workers.submit<unknown>({
      type: kind === "stars" ? "starMapFetch" : "skyPackFetch",
      payload,
      io: true,
      ...common,
    });
    const decoded: Job<T> = workers.submit<T>({
      type: kind === "stars" ? "starMapDecode" : "skyPackDecode",
      payload: ([result]) =>
        kind === "stars"
          ? (result as Record<string, unknown>)
          : { fetched: result },
      transfer: (message) =>
        kind === "stars"
          ? (message.faces as ArrayBuffer[])
          : [
              (message.fetched as { points: ArrayBuffer }).points,
              (message.fetched as { background: ArrayBuffer }).background,
            ],
      after: [fetched],
      ...common,
    });
    // The fetch's own failure reaches the caller, not "a job it runs after
    // failed"; the decode's rejection is then the same one, already handled.
    decoded.promise.catch(() => {});
    return fetched.promise.then(() => decoded.promise);
  }

  readonly aheadCamera = new Camera();
  /**
   * Counts the loop's ticks (after their listeners) and renders: a body
   * camera computed in an earlier one is computed again, so a camera
   * written in place without `version++` is never drawn stale.
   */
  cameraTick = 0;
  /** The view being written's anchor table, float64 (`writeView`). */
  readonly anchorEyes = createAnchorEyes();
  /** When the engine was created (`performance.now()`): `Engine.time`'s zero, which never moves. */
  readonly startTime = performance.now();
  /**
   * The shader clock: what views' `time` and the records' transition and
   * imagery fade starts share, seconds since an epoch that starts at
   * `startTime` and moves forward each hour (`TransitionClock`). It is not
   * `Engine.time`: that one only counts up.
   */
  readonly clock = new TransitionClock(this.startTime);

  /** `styleTime` of the render under way (`fixStyleTime`); 0 before the first. */
  private styleSeconds = 0;

  /**
   * Fixes the style time for the render that begins at `nowMs`
   * (`performance.now()`), after the clock's rebase for it: once a render, so
   * every writer in the render reads the same value.
   */
  fixStyleTime(nowMs: number): void {
    this.styleSeconds = this.clock.seconds(nowMs);
  }

  /**
   * The time the style language's `${view.time}` and the shaders'
   * `fsInput.time` and `vsInput.time` show, seconds, for the render under way.
   * The view block's `time` (which the point kernels' `styleTime()` read) and
   * the model pool's `pool.time` both take it from here, so a style's
   * `${view.time}` is one value on a point layer and a model layer, within a
   * tick too. It is the shader clock, which drops by whole hours at a rebase
   * (`TransitionClock`).
   *
   * INTERIM. These user-facing times are experimental and go away: user
   * shaders and styles are to get time only as declared IR viewer inputs (a
   * phase over a declared period, and the elapsed time since a declared
   * start, both float64 on the CPU), CS-1407 and CS-1403 (CS-1247). The engine
   * keeps this internal rebased clock for its transitions. A monotonic time
   * would not be a change to this function alone: it needs a separate field,
   * since the records' transition and imagery fade words keep a time against
   * the engine's (rebased) clock and must not move to it.
   */
  styleTime(): number {
    return this.styleSeconds;
  }

  /** When the last render began (`performance.now()` ms; 0: none yet). */
  lastRenderAt = 0;
  /**
   * The smoothed interval between rendered frames, ms (0: not yet known):
   * what `transitionSeconds` stretches the transitions by.
   */
  frameIntervalMs = 0;
  /**
   * How long a geomorph or an imagery cross-fade takes now, seconds
   * (`transitionSeconds`): computed once per render, written into the view
   * block, and read by the tilesets for when their transitions end.
   */
  transitionSeconds = TRANSITION_SECONDS;
  /**
   * The dirty flags of engine-wide state (`Revisions`): the tick draws every
   * view when one moved since it last looked. The engine sets their wake.
   */
  readonly revisions = new Revisions();

  /**
   * A render begins at `nowMs` (`performance.now()`): updates the smoothed
   * interval between renders (a gap of a second or more is an idle loop, not
   * the cadence) and with it the transitions' duration, once for the render.
   */
  beginRender(nowMs: number): void {
    const gap = nowMs - this.lastRenderAt;
    if (this.lastRenderAt > 0 && gap < 1000) {
      this.frameIntervalMs =
        this.frameIntervalMs === 0
          ? gap
          : this.frameIntervalMs * 0.8 + gap * 0.2;
    }
    this.lastRenderAt = nowMs;
    this.transitionSeconds = transitionSeconds(this.frameIntervalMs);
  }

  readonly terrainLoader = (
    request: Parameters<TerrainLoader>[0],
    signal: AbortSignal,
  ) =>
    this.workers.request<{ asset: GltfAsset; info: TerrainTileInfo }>(
      "terrain",
      request,
      signal,
    );
  /** `selectionFor`'s inputs of the current update, by world and anchor. */
  readonly selections = new UpdateSelections();
  /** The prefetch camera re-expressed in such an anchor. */
  readonly selectionAhead = new Camera();
  /** `selectionCasters`' fit (the tick's own is `cascades`). */
  readonly selectionCascades = createShadowCascades();
  lastUpdateAt = 0;
  /** Time since the previous update, ms (60 Hz until measured). */
  lastUpdateInterval = 1000 / 60;
  budgetFilled = false;
  readonly frameIntervals = new Float64Array(31);
  frameIntervalCount = 0;
  /**
   * What is left of this tick's budget: upload bytes, and main-
   * thread time for building external tilesets' tile trees (at least one
   * of each happens per tick).
   */
  readonly uploadBudget = {
    /** Scale of the per-tick limits this tick (uploadScale). */
    scale: 1,
    bytes: 0,
    uploads: 0,
    ms: 0,
    /** CPU left for uploads this tick, ms (Infinity at 1x or less). */
    uploadMs: Infinity,
    trees: 0,
  };
  /** Content was still waiting to upload when the last update ended. */
  uploadsWaiting = false;
  tilesetRotation = 0;
}
