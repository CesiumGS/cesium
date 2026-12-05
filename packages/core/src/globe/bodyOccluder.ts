// The body as an occluder (`streaming/occluders.ts`). Horizon culling's
// ellipsoid is the body's shape as 1.x knows it; under a curvilinear map the drawn Earth
// is another shape, so this occluder takes its shape from the drawn terrain.
//
// Premise. The globe's drawn terrain (with the bare ellipsoid under it, which
// counts as part of it) is a closed, opaque surface around the body's center.
// If the camera is outside it, whatever lies inside it is hidden. Scaled space
// is the one where the body's ellipsoid is the unit sphere (x ⊘ radii, as
// 1.x's EllipsoidalOccluder): the ellipsoid of scale s is the sphere of radius
// s there. If every point of the drawn terrain that the camera could see has a
// scaled norm of at least s, the surface encloses the ellipsoid of scale s,
// which is an occluder for the camera by the usual horizon test, with the
// radii times s.
//
// Which s. The ball of scaled radius R is a sound occluder for a camera at
// scaled distance c > R when the drawn terrain that the camera could see of
// it lies at scaled radius R or more, that is, over the cap of angular
// radius acos(R / c) about the camera's direction (padded for the radii's
// difference from a sphere's and for the camera's cell). As R grows the cap
// shrinks, so the smallest bound over it does not fall: the largest R with
// (smallest bound over cap(R)) >= R is found by bisection, each test a walk
// over the tiles meeting the cap. A walk's result is used only once it has
// settled (below), and only above the floor.
//
// Skirts are left out of these bounds. The occluder only has to lie inside
// the closed, opaque surface the tops of the tiles make; skirts are extra
// geometry hung below that surface to hide cracks, and they do not change
// whether the surface encloses the ball: a ray that slips through a hairline
// crack at the surface meets the skirt curtains there, far above the ball.
// (Skirts stay in the tiles' cull volumes, as everywhere.)
//
// Per-tile lower bounds are a min-hierarchy: a tile's bound is the smallest
// of its four children's when it has them (a child with no data of its own is
// drawn from its parent, whose bound then counts), else its own. A tile's own
// bound is made once its heights are resident: its mesh's (its vertices
// through the curvilinear map's map, less the most a triangle's chord dips
// under the shell its vertices lie on). Without resident heights it is the
// nearest loaded ancestor's, less the most a tile below it can dip under its
// mesh: the ancestor's geometric error, stretched along the normal by the
// curvilinear map there. (So the drawn surface is taken to be the finest
// tiles loaded, the premise the floor's chord term shares.)
//
// The floor (the owner, CS-1532). Terrain tiles carry no sound bound for
// what their descendants will draw, so no rule over the loaded tiles alone is
// both sound and early (five rounds of CS-90 found a gap in each). The
// occluder always has a floor instead: the body's lowest stated surface
// (`Options.floor`, the body's `terrainBand`), as the curvilinear map draws
// it (`heightRange`, so a ×10 exaggeration draws it ten times as deep), as a
// scale (a point h below the ellipsoid has a scaled norm of at least
// 1 + h / R_MIN), times the smallest chord keep of the meshes drawn now
// (`chordKeep`: a drawn triangle dips below its vertices). It needs no walk
// and no bound of a tile's descendants, and it culls the far side from the
// first tick. The stated surfaces come from `scene/Body.ts`: Earth's
// terrainBand.min is -11,000 m (the Challenger Deep: Gardner et al. 2014's deepest
// sounding, not the deepest published figure (see `scene/Body.ts`), 10,984 ± 25 m at 95%, lies about 10,950 m below the ellipsoid
// if measured from mean sea level: a margin of about 50 m, 25 m at the 95%
// limit, ten times that as drawn under a ×10 map; the sources and the
// second one compared are in `scene/Body.ts`),
// the Moon's -9,200 m below the 1,737.4 km lunar datum (the South
// Pole-Aitken basin's floor, rounded out), and Mars's -11,000 m (MOLA's
// -8,200 m at Hellas Planitia, above the areoid, with a margin for the
// areoid's offset from the ellipsoid; NASA PDS Geosciences Node). This
// occluder's shape is WGS84's, so a globe gives it Earth's floor only, and
// none on another body. No terrain source states its own minimum height
// yet; one that does would give a tighter floor. Under a map without
// `heightRange` there is no floor.
//
// Settled walks only tighten it. A walk's result counts once the walk
// completes and the tiles under the cap of the pass that found it are what
// they were when that pass began (`capCount`: the tiles there, and those
// with heights of their own, so a load or a new child under the cap shows;
// a load elsewhere doesn't). It is dropped back to the floor as soon as a
// tile under that cap loads or appears, and on a camera-cell, map or unload
// change. A new walk's result replaces the old one, never the larger of the
// two, and the scale in force is the larger of the floor and the settled
// result. No partial result is ever used.
//
// Exact bounds are made where they bind, in chunks (`BoundJob`). While the
// engine's loop runs the job system's apply phase (`Options.jobs`), the walk
// is a slice job of it (its own job type, `occluder-walk`), sharing the
// phase's budget with the other main-thread work, with a floor of its own
// (`BUDGET_MS`) so streaming can't starve it. Without the phase, a call steps
// the walk for its own time budget, as before the job system.
//
// The cost. Until a walk settles, culling near the horizon is looser by the
// floor's depth: 11 km on Earth at 1× (a scale of about 0.998), 110 km
// under a ×10 map (about 0.983), more by the chord dip of the coarsest mesh
// drawn. While tiles stream under a view's cap, walks rarely settle, so the
// floor is what it culls with. CS-1527 measures the cost. Nothing pops,
// since culling only ever removes hidden tiles.
//
// It is on only while the premise holds: the globe is shown with no regions
// (cuts, translucent ground), the curvilinear map can map points, and the camera is
// outside the surface (its scaled norm exceeds s). Otherwise `hidden` is false.
import { isCancel } from "../io/fetchFailure.ts";
import type { Job, Jobs } from "../io/Jobs.ts";
import { Ellipsoid } from "../math/ellipsoid.ts";
import {
  horizonCullingPointOn,
  isScaledSpacePointVisibleOn,
} from "../math/horizon.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { BodyShape, Occluder } from "../streaming/occluders.ts";
import type { SelectionView } from "../streaming/Stepwise.ts";
import type { Tile } from "../streaming/Tile.ts";
import {
  drawnTile,
  type TileCurvilinearMap,
} from "../streaming/tileCurvilinearMap.ts";
import type { TileVolume } from "../streaming/volumes.ts";
import { flatTerrainHeights, type TerrainHeights } from "./quantizedMesh.ts";
import { soundError } from "./terrainRefit.ts";

const ellipsoid = Ellipsoid.WGS84;
const RADII = ellipsoid.radii;
const R_MIN = Math.min(...RADII);

/** Main-thread time a call may spend on a view's bound without the apply phase, ms; and the walk's floor in each apply phase. */
const BUDGET_MS = 1;
/** How close to the largest sound radius the bisection goes (scaled units, about 600 m). */
const TOLERANCE = 1e-4;
/** Vertices a bound reads between looks at the clock. */
const CHUNK = 256;
/** The chord term's angle (`keepOfEdge`) is padded by this factor: margin for the curvilinear map's stretch along the surface and the body's flattening (the scaled arc exceeds the longitude-latitude edge by up to about 0.34%, a/b − 1, about 0.6% of the angle near the clamp). */
const CHORD_MARGIN = 1.1;
/** The camera's cell for a kept cap, rad. */
const CELL = 0.02;
/** The ellipsoid's flat tiles stand for their subtrees from this level (finer ones only raise a bound). */
const FLAT_LEVELS = 6;

interface Options {
  readonly root: Tile;
  /** The globe is the ellipsoid's flat tiles, with no heights of its own. */
  readonly flat: boolean;
  /** Whether the premise holds for the globe itself now (shown, no regions). */
  enabled(): boolean;
  /** Occluders sharing the anchor that bound the same surface (the ellipsoid under terrain). */
  partners?(): readonly BodyOccluder[];
  /**
   * The body's stated terrain, m above its ellipsoid (`Body.terrainBand`;
   * 0 to 0 for the ellipsoid's flat tiles): the floor's lowest surface (the
   * module's note). Absent: no floor, only settled walks.
   */
  readonly floor?: { readonly min: number; readonly max: number };
  /**
   * The engine's job system. While its loop runs the apply phase
   * (`phased`), a view's walk is a slice job of it (`Jobs.slice`). Otherwise
   * (absent, before the loop starts or after it stops), each call steps the
   * walk for `budgetMs`.
   */
  readonly jobs?: Pick<Jobs, "slice" | "phased">;
  /** Time a call may spend on a view's walk outside the apply phase, ms (default 1). */
  readonly budgetMs?: number;
  /** A walk's result changed the scale in the apply phase: the loop should tick again to use it. */
  wake?(): void;
  /** A walk on the apply phase failed (the error, not a cancel). Absent: the error is dropped. */
  report?(error: unknown): void;
  /** Counts the tiles unloaded: a bound made before one may be too high. Absent: nothing is reused across calls. */
  unloads?(): number;
  /**
   * Changes whenever tiles load or appear: when it has, the tiles under a
   * settled walk's cap are counted again (the module's note). Absent: they
   * are counted on every call.
   */
  signature?(): number;
}

interface Exact {
  readonly key: string;
  readonly heights: TerrainHeights;
  /** The smallest scaled norm of the tile's surface (tops, not skirts). */
  readonly value: number;
}

/** Which tiles lie under a cap: those that exist, and those with heights of their own (`capCount`). */
interface Count {
  readonly tiles: number;
  readonly loaded: number;
}

/** A cap about a direction: the cosine of its angle. */
interface Cap {
  readonly direction: Vec3;
  readonly cos: number;
}

interface ViewState {
  /**
   * A settled walk's scale in force, the cap it was found over, what lay
   * under that cap when its pass began, and the signature it was last
   * checked at.
   */
  current?: {
    place: string;
    scale: number;
    cap: Cap;
    count: Count;
    checked: number;
  };
  job?: BoundJob;
  /** The job system's slice that steps `job`, when there is one. */
  slice?: Job<number | undefined>;
}

/**
 * The bound as a resumable job. `step(budgetMs)` runs it for at most about
 * that long and says whether the walk is `done`; its result, once it is, is
 * `best`: the largest radius found sound, with the cap of the pass that
 * found it and what lay under that cap when the pass began. Nothing is used
 * before the walk completes (the module's note). `cancel()` abandons it (a
 * curvilinear map, camera-cell or unload change): its results are void.
 * `place` names what it was made for.
 */
export class BoundJob {
  private readonly steps: Generator<void, void>;
  private canceled_ = false;
  private result: { s: number; cap: Cap; count: Count } | undefined;
  private start_: { cap: Cap; count: Count } | undefined;
  private deadline = 0;
  constructor(
    owner: BodyOccluder,
    curvilinearMap: TileCurvilinearMap,
    readonly place: string,
    center: Vec3,
    top: number,
    start: number,
  ) {
    this.steps = owner.walk(
      curvilinearMap,
      center,
      top,
      start,
      (s, cap, count) => {
        this.result = { s, cap, count };
      },
      (cap, count) => {
        this.start_ = { cap, count };
      },
      () => performance.now() >= this.deadline,
    );
  }

  /** The largest sound radius found, with its pass's cap and count; the walk's result once it is done. */
  get best(): { s: number; cap: Cap; count: Count } | undefined {
    return this.result;
  }

  /** The cap of the walk's lowest radius, and what lay under it when the walk began: what a walk that finds nothing above it settles on. */
  get start(): { cap: Cap; count: Count } | undefined {
    return this.start_;
  }

  /** Whether it was canceled: its results are void. */
  get canceled(): boolean {
    return this.canceled_;
  }

  step(budgetMs: number): { done: boolean } {
    if (this.canceled_) {
      return { done: true };
    }
    this.deadline = performance.now() + budgetMs;
    return { done: this.steps.next().done === true };
  }

  cancel(): void {
    this.canceled_ = true;
    this.steps.return();
  }
}

interface Prepared {
  /** The scale this occluder's own surface supports; undefined: none. */
  own: number | undefined;
}

let flatHeights: TerrainHeights | undefined;

export class BodyOccluder implements Occluder {
  private readonly bounds = new WeakMap<Tile, Exact>();
  /** Each tile's chord keep (`chordKeep`), for the heights it was made from. */
  private readonly keeps = new WeakMap<
    Tile,
    { heights: TerrainHeights; keep: number }
  >();
  private readonly prepared = new Map<number, Prepared>();
  private readonly states = new Map<number, ViewState>();
  private keyNow = "";
  /** The floor made last, and what it was made from. */
  private floorNow?: {
    key: string;
    signature: number;
    unloads: number;
    value: number;
  };

  constructor(private readonly options: Options) {}

  prepare(view: SelectionView): void {
    this.prepared.set(view.id, { own: this.compute(view) });
  }

  hidden(bound: TileVolume, view: SelectionView): boolean {
    const scale = this.scaleFor(view);
    if (scale === undefined) {
      return false;
    }
    const radii = [RADII[0]! * scale, RADII[1]! * scale, RADII[2]! * scale];
    const point = occludeePoint(bound, radii);
    return (
      point !== undefined &&
      !isScaledSpacePointVisibleOn(radii, view.position, point)
    );
  }

  /** The scale of the ellipsoid that hides what is inside it from `view`'s camera: the smallest of this surface's and its partners'; undefined where none is proven. */
  scaleFor(view: SelectionView): number | undefined {
    let scale = this.prepared.get(view.id)?.own;
    for (const partner of this.options.partners?.() ?? []) {
      if (partner === this) {
        continue;
      }
      const other = partner.ownFor(view);
      if (other === undefined) {
        return undefined;
      }
      scale = scale === undefined ? undefined : Math.min(scale, other);
    }
    return scale;
  }

  /** The occluder's shape for `view`, for a depth pyramid to rasterize: the body's ellipsoid scaled by `s`. */
  shape(view: SelectionView): BodyShape | undefined {
    const s = this.scaleFor(view);
    return s === undefined
      ? undefined
      : {
          center: [0, 0, 0] as unknown as Vec3,
          radii: [
            RADII[0]! * s,
            RADII[1]! * s,
            RADII[2]! * s,
          ] as unknown as Vec3,
        };
  }

  /** This surface's scale for `view` (not its partners'), as `prepare` made it. */
  ownFor(view: SelectionView): number | undefined {
    const p = this.prepared.get(view.id);
    return p ? p.own : this.compute(view);
  }

  /**
   * The scheduling adapter: answers with the larger of the floor and the
   * view's settled walk's scale (the module's note). A settled scale is
   * dropped, back to the floor, when its camera cell, curvilinear map or the
   * unloads change, or when what lies under its cap does; a walk starts
   * whenever the view has none (a walk that finds nothing above the floor
   * settles on the floor alone), as a slice job of the apply phase
   * (`Options.jobs`; without it, stepped for the call's budget).
   */
  private compute(view: SelectionView): number | undefined {
    const curvilinearMap = view.curvilinearMap;
    if (!curvilinearMap?.images || !this.options.enabled()) {
      // The premise fails: a walk running for it would spend the phase's
      // budget on a scale nothing reads.
      const idle = this.states.get(view.id);
      if (idle) {
        this.stop(idle);
      }
      return undefined;
    }
    const key = `${curvilinearMap.version}:${curvilinearMap.scaleVersion ?? 0}`;
    this.keyNow = key;
    const signature = this.options.signature?.() ?? NaN;
    const unloads = this.options.unloads?.() ?? NaN;
    const floor = this.floorFor(curvilinearMap, key, signature, unloads);
    const camera = view.position;
    const c = scaledNorm(camera);
    const direction = unit(camera);
    const lon = Math.round(Math.atan2(direction[1]!, direction[0]!) / CELL);
    const lat = Math.round(Math.asin(direction[2]!) / CELL);
    const top = Math.ceil(c * 1e4) / 1e4;
    const place = `${lon},${lat},${top}|${key}|${unloads}`;
    let state = this.states.get(view.id);
    if (!state) {
      state = {};
      this.states.set(view.id, state);
    }
    if (state.current && state.current.place !== place) {
      state.current = undefined;
    }
    if (state.job && state.job.place !== place) {
      this.stop(state);
    }
    // A load under a settled scale's cap drops it back to the floor at once.
    const current = state.current;
    if (current && (Number.isNaN(signature) || current.checked !== signature)) {
      if (
        sameCount(this.capCount(this.options.root, current.cap), current.count)
      ) {
        current.checked = signature;
      } else {
        state.current = undefined;
      }
    }
    if (!state.job && !state.current) {
      const center = [
        Math.cos(lat * CELL) * Math.cos(lon * CELL),
        Math.cos(lat * CELL) * Math.sin(lon * CELL),
        Math.sin(lat * CELL),
      ] as unknown as Vec3;
      state.job = new BoundJob(
        this,
        curvilinearMap,
        place,
        center,
        top,
        // The floor is sound already: start the bisection there.
        floor ?? 0,
      );
    }
    if (state.job) {
      if (this.options.jobs?.phased) {
        if (!state.slice) {
          this.slice(state, state.job);
        }
      } else if (!state.slice) {
        // No apply phase: this call's own budget, as before the job system.
        const job = state.job;
        if (job.step(this.options.budgetMs ?? BUDGET_MS).done) {
          this.settle(state, job, signature);
          if (state.job === job) {
            state.job = undefined;
          }
        }
      }
    }
    const settled = state.current?.scale ?? 0;
    const scale = Math.max(floor ?? 0, settled);
    return c > scale && scale > 0 ? scale : undefined;
  }

  /**
   * The floor (the module's note): the body's lowest stated surface, as the
   * curvilinear map draws it, less the most a drawn triangle's chord dips.
   * Undefined without a stated surface, or under a map that doesn't draw
   * heights in closed form (`heightRange`).
   */
  private floorFor(
    curvilinearMap: TileCurvilinearMap,
    key: string,
    signature: number,
    unloads: number,
  ): number | undefined {
    const band = this.options.floor;
    if (!band || !curvilinearMap.heightRange) {
      return undefined;
    }
    const kept = this.floorNow;
    // `signature` (loads and new tiles) is unchanged by a load and an
    // eviction in one interval, so the unloads are in the key too.
    if (
      kept &&
      kept.key === key &&
      kept.signature === signature &&
      kept.unloads === unloads
    ) {
      return kept.value;
    }
    // A point h below the ellipsoid (h < 0) has a scaled norm of at least
    // 1 + h / R_MIN: it is the surface point (norm 1) plus h along a unit
    // normal, which moves a scaled norm by at most |h| / R_MIN.
    const lowest = curvilinearMap.heightRange(band.min, band.max).min;
    const surface = 1 - Math.max(0, -lowest) / R_MIN;
    const value = surface * this.floorKeep(this.options.root, 1);
    this.floorNow = { key, signature, unloads, value };
    return value;
  }

  /**
   * The smallest chord keep (`chordKeep`) of the meshes drawn under `tile`,
   * over the same min-hierarchy as the walk's bounds: a tile's own mesh
   * where it has no four children, or where a child is drawn from it; a
   * tile with no heights of its own is drawn from the nearest one above it
   * (`inherited`).
   */
  private floorKeep(tile: Tile, inherited: number): number {
    const source = tile.globe?.upsampledFrom ?? tile;
    const heights =
      source.globe?.heights ??
      (this.options.flat && tile.globe
        ? (flatHeights ??= flatTerrainHeights())
        : undefined);
    const own =
      heights && source.globe ? this.keepOf(source, heights) : inherited;
    const kids = tile.children;
    if (kids.length > 0 && (kids.length === 4 || tile.globe === undefined)) {
      let keep = tile.globe ? 1 : Infinity;
      for (const kid of kids) {
        keep = Math.min(
          keep,
          kid.fillFromParent ? own : this.floorKeep(kid, own),
        );
      }
      return Number.isFinite(keep) ? keep : 1;
    }
    return tile.globe ? own : 1;
  }

  private keepOf(source: Tile, heights: TerrainHeights): number {
    const kept = this.keeps.get(source);
    if (kept && kept.heights === heights) {
      return kept.keep;
    }
    const keep = chordKeep(source, heights);
    this.keeps.set(source, { heights, keep });
    return keep;
  }

  /** What lies under `cap` below `tile`: every tile meeting it, and those with heights of their own. */
  private capCount(tile: Tile, cap: Cap): Count {
    if (!meetsCap(tile, cap)) {
      return { tiles: 0, loaded: 0 };
    }
    let tiles = tile.globe ? 1 : 0;
    let loaded = tile.globe?.heights ? 1 : 0;
    for (const kid of tile.children) {
      const below = this.capCount(kid, cap);
      tiles += below.tiles;
      loaded += below.loaded;
    }
    return { tiles, loaded };
  }

  /**
   * Hands `job` to the apply phase as a slice job; its result is used once
   * the walk completes (`settle`), and wakes the loop when it changes the
   * scale. Asked to run unbounded (the loop stopped, and the phase runs
   * what is left), it takes only the call's budget and hands the walk back
   * to the calls (`compute`), which step it from then on.
   */
  private slice(state: ViewState, job: BoundJob): void {
    const jobs = this.options.jobs!;
    const end = () => {
      if (state.job === job) {
        state.job = undefined;
        state.slice = undefined;
      }
    };
    const slice = jobs.slice<number>({
      type: "occluder-walk",
      minMs: BUDGET_MS,
      step: (budgetMs) => {
        const unbounded = budgetMs === Infinity;
        let result: { done: boolean };
        try {
          result = job.step(
            unbounded ? (this.options.budgetMs ?? BUDGET_MS) : budgetMs,
          );
        } catch (error) {
          // Cleared now, so the next tick starts a walk again; the job
          // system fails the slice, and `report` hears of it below.
          job.cancel();
          end();
          throw error;
        }
        if (result.done) {
          end();
          if (this.settle(state, job, this.options.signature?.() ?? NaN)) {
            this.options.wake?.();
          }
          const best = job.best?.s;
          return best === undefined
            ? { done: true }
            : { partial: best, done: true };
        }
        if (unbounded && state.job === job) {
          state.slice = undefined; // the calls step it from here
        }
        return { done: unbounded };
      },
      cancel: () => {
        job.cancel();
        end();
      },
    });
    slice.promise.catch((error: unknown) => {
      // A cancel only means the walk's inputs changed; anything else is a
      // fault in the walk.
      if (!isCancel(error)) {
        this.options.report?.(error);
      }
    });
    if (
      state.job === job &&
      (slice.state === "queued" || slice.state === "running")
    ) {
      state.slice = slice;
    }
  }

  /** Ends a view's walk (its inputs changed). */
  private stop(state: ViewState): void {
    const { job, slice } = state;
    state.job = undefined;
    state.slice = undefined;
    slice?.cancel();
    job?.cancel();
  }

  /** Ends every view's walk (the occluder is removed). */
  dispose(): void {
    for (const state of this.states.values()) {
      this.stop(state);
    }
    this.states.clear();
    this.prepared.clear();
  }

  /**
   * A completed walk's result, if it settled (the module's note): what lies
   * under the cap of the pass that found it is what lay there when that pass
   * began. It replaces the scale in force, never the larger of the two; a
   * walk that found none above the floor leaves only the floor. Unsettled,
   * nothing is taken, and the next call starts a walk over the tiles as they
   * are. Returns whether the settled scale changed.
   */
  private settle(state: ViewState, job: BoundJob, signature: number): boolean {
    if (job.canceled) {
      return false;
    }
    const before = state.current?.scale ?? 0;
    // Its result, or, with none above the floor, the floor's own cap.
    const made = job.best ?? (job.start && { s: 0, ...job.start });
    if (
      !made ||
      !sameCount(this.capCount(this.options.root, made.cap), made.count)
    ) {
      state.current = undefined;
      return before !== 0;
    }
    state.current = {
      place: job.place,
      scale: made.s,
      cap: made.cap,
      count: made.count,
      checked: signature,
    };
    return made.s !== before;
  }

  /**
   * The resumable walk (`BoundJob`): bisection for the largest sound radius
   * in [`start`, `top`] (`start`, the floor, is sound already and is not
   * tested). `yield` hands control back at a node when the budget is spent.
   * `found` hears each radius found sound, with its pass's cap and what lay
   * under that cap when the pass began.
   */
  *walk(
    curvilinearMap: TileCurvilinearMap,
    center: Vec3,
    top: number,
    start: number,
    found: (s: number, cap: Cap, count: Count) => void,
    began: (cap: Cap, count: Count) => void,
    expired: () => boolean,
  ): Generator<void, void> {
    this.keyNow = `${curvilinearMap.version}:${curvilinearMap.scaleVersion ?? 0}`;
    const lowest = capOf(start, center, top);
    began(lowest, this.capCount(this.options.root, lowest));
    let low = start;
    let high = top;
    while (high - low > TOLERANCE) {
      const mid = (low + high) / 2;
      const cap = capOf(mid, center, top);
      const count = this.capCount(this.options.root, cap);
      if (yield* this.sound(mid, curvilinearMap, cap, top, expired)) {
        low = mid;
        found(mid, cap, count);
      } else {
        high = mid;
      }
    }
  }

  /**
   * Whether the ball of scaled radius `radius` is sound: the smallest bound
   * over `cap` (the cap it leaves the camera) is at least `radius`. Walks
   * over what is made already and, while that falls short, makes the exact
   * bound of the tile that sets it (or of its nearest loaded ancestor that
   * has none yet), until it passes or nothing that sets it can be made more
   * exact.
   */
  private *sound(
    radius: number,
    curvilinearMap: TileCurvilinearMap,
    cap: Cap,
    top: number,
    expired: () => boolean,
  ): Generator<void, boolean> {
    if (!(radius < top)) {
      return false;
    }
    for (;;) {
      const found = yield* this.peekBound(
        this.options.root,
        curvilinearMap,
        cap,
        expired,
      );
      if (found.value >= radius) {
        return true;
      }
      const target = this.unmade(found.tile, curvilinearMap);
      if (!target) {
        return false;
      }
      yield* this.resident(target, curvilinearMap, expired);
      if (expired()) {
        yield;
      }
    }
  }

  /**
   * The tile at or above `tile`, nearest the root, with resident heights and
   * no bound made yet: refining from the top, a coarse bound serves every
   * tile under it before any finer one is made.
   */
  private unmade(
    tile: Tile | undefined,
    _CurvilinearMap: TileCurvilinearMap,
  ): Tile | undefined {
    let found: Tile | undefined;
    for (let t = tile; t?.globe; t = t.parent) {
      const source = t.globe.upsampledFrom ?? t;
      if (
        (source.globe?.heights ?? (this.options.flat ? true : undefined)) &&
        this.cached(t) === undefined
      ) {
        found = t;
      }
    }
    return found;
  }

  /** A bound made already for `tile`, if still good. */
  private cached(tile: Tile): Exact | undefined {
    const source = tile.globe?.upsampledFrom ?? tile;
    const heights =
      source.globe?.heights ??
      (this.options.flat ? (flatHeights ??= flatTerrainHeights()) : undefined);
    const kept = this.bounds.get(tile);
    return kept && kept.key === this.keyNow && kept.heights === heights
      ? kept
      : undefined;
  }

  /** `bound` over what is made already: the smallest, and the tile whose own bound it is. */
  private *peekBound(
    tile: Tile,
    curvilinearMap: TileCurvilinearMap,
    cap: Cap,
    expired: () => boolean,
  ): Generator<void, { value: number; tile: Tile | undefined }> {
    if (expired()) {
      yield;
    }
    if (!meetsCap(tile, cap)) {
      return { value: Infinity, tile: undefined };
    }
    if (
      tile.globe &&
      (this.options.flat
        ? tile.globe.level >= FLAT_LEVELS
        : tile.residentBelow === 0 &&
          !tile.globe.heights &&
          !tile.globe.upsampledFrom)
    ) {
      return { value: this.peekOwn(tile, curvilinearMap), tile };
    }
    const kids = tile.children;
    if (kids.length > 0 && (kids.length === 4 || tile.globe === undefined)) {
      let best: { value: number; tile: Tile | undefined } = {
        value: Infinity,
        tile: undefined,
      };
      let fills = false;
      for (const kid of kids) {
        if (kid.fillFromParent) {
          fills = true;
        } else {
          const r = yield* this.peekBound(kid, curvilinearMap, cap, expired);
          if (r.value < best.value) {
            best = r;
          }
        }
      }
      if (fills) {
        const own = this.peekOwn(tile, curvilinearMap);
        if (own < best.value) {
          best = { value: own, tile };
        }
      }
      return best;
    }
    return { value: this.peekOwn(tile, curvilinearMap), tile };
  }

  /** `own` from the bounds made already: the tile's own, else the nearest ancestor's less its error (0 with none). */
  private peekOwn(tile: Tile, curvilinearMap: TileCurvilinearMap): number {
    const mine = this.cached(tile);
    if (mine) {
      return mine.value;
    }
    for (let a = tile.parent; a?.globe; a = a.parent) {
      const base = this.cached(a);
      if (base) {
        return this.derived(a, base.value, curvilinearMap);
      }
    }
    return 0;
  }

  /** The bound under ancestor `a` (its bound `tops`): its error, stretched along the normal. */
  private derived(
    a: Tile,
    tops: number,
    curvilinearMap: TileCurvilinearMap,
  ): number {
    const drawn = drawnTile(a, curvilinearMap);
    const stretch = Math.max(1, drawn.slopeMax ?? drawn.sigmaMax);
    const error = soundError(a.globe!.refit);
    return Math.max(0, tops - (error * stretch) / R_MIN);
  }

  /** The exact bound of a tile's own mesh, cached; undefined without resident heights . */
  private *resident(
    tile: Tile,
    curvilinearMap: TileCurvilinearMap,
    expired: () => boolean,
  ): Generator<void, Exact | undefined> {
    const source = tile.globe?.upsampledFrom ?? tile;
    const heights =
      source.globe?.heights ??
      (this.options.flat ? (flatHeights ??= flatTerrainHeights()) : undefined);
    if (!heights || !source.globe) {
      return undefined;
    }
    const kept = this.bounds.get(tile);
    if (kept && kept.key === this.keyNow && kept.heights === heights) {
      return kept;
    }
    const value = yield* exactBound(source, heights, curvilinearMap, expired);
    if (value === undefined) {
      return undefined;
    }
    const made = { key: this.keyNow, heights, value };
    this.bounds.set(tile, made);
    return made;
  }
}

/** The cap a ball of scaled radius `radius` leaves a camera in the cell about `center` (scaled norm at most `top`): grown to hold every camera in the cell, and for the radii's difference from a sphere's. */
function capOf(radius: number, center: Vec3, top: number): Cap {
  const angle = Math.min(
    Math.PI,
    Math.acos(Math.min(1, radius / top)) * 1.02 + 1e-4 + CELL * 1.5,
  );
  return { direction: center, cos: Math.cos(angle) };
}

function sameCount(a: Count, b: Count): boolean {
  return a.tiles === b.tiles && a.loaded === b.loaded;
}

/**
 * How far a flat triangle stays out, as a factor of its vertices' least
 * radius, given its longest edge `edge` as an angle at the body's center, rad
 * (`chordKeep` measures it in longitude and latitude, which an edge's arc
 * never exceeds on a sphere; on the ellipsoid the scaled arc can exceed it by
 * up to a/b − 1, about 0.34%, which the margin covers). Derived on a sphere (CS-1568): an edge of angle
 * θ has a chord of 2·sin(θ/2), and a triangle with that longest chord fits
 * in a circle of its plane of radius at most 2·sin(θ/2) / √3 (its
 * circumcircle when it is acute, whose radius is the longest side over
 * 2·sin of the largest angle, at least 60°; the circle on its longest side
 * when it is right or obtuse, of half that side: the third vertex then lies in
 * the ball whose diameter is the longest side, which meets the sphere in a
 * cap of half the longest arc, inside the same angle). So the three vertices'
 * directions lie in a cap of angle asin(2·sin(θ/2) / √3) about a direction n, so every point p of the triangle has
 * |p| ≥ p·n ≥ r·cos(that angle), r its vertices' least radius, at any heights
 * above r. An equilateral triangle meets it exactly. The angle is padded by
 * `CHORD_MARGIN` and clamped at a quarter turn: past that the triangle may
 * reach the center, and it keeps nothing (exactly 0, so a floor on it gives
 * no occluder). The flat circumradius, edge / √3, falls below the sphere's
 * angle as edges grow, and past about 1.85 rad even its padded value did.
 */
export function keepOfEdge(edge: number): number {
  // An arc is at most half a turn, however long the edge in longitude and
  // latitude; and a bound past the unit circle is a cap of a quarter turn.
  const chord = 2 * Math.sin(Math.min(Math.PI, edge) / 2);
  const angle = Math.asin(Math.min(1, chord / Math.sqrt(3))) * CHORD_MARGIN;
  // cos(angle), clamped at a quarter turn: sin(π/2 - angle), never below 0.
  return Math.sin(Math.max(0, Math.PI / 2 - angle));
}

/** How far a mesh's triangles stay out (`keepOfEdge` of its longest edge). */
function chordKeep(tile: Tile, heights: TerrainHeights): number {
  const r = tile.globe!.rectangle;
  const width = r.east - r.west;
  const depth = r.north - r.south;
  const t = heights.triangles;
  let edge = 0;
  for (let k = 0; k + 2 < t.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = t[k + e]!;
      const b = t[k + ((e + 1) % 3)]!;
      edge = Math.max(
        edge,
        Math.hypot(
          ((heights.u[a]! - heights.u[b]!) / 32767) * width,
          ((heights.v[a]! - heights.v[b]!) / 32767) * depth,
        ),
      );
    }
  }
  return keepOfEdge(edge);
}

function scaledNorm(p: ArrayLike<number>): number {
  return Math.hypot(p[0]! / RADII[0]!, p[1]! / RADII[1]!, p[2]! / RADII[2]!);
}

function unit(p: ArrayLike<number>): Vec3 {
  const n = Math.hypot(p[0]!, p[1]!, p[2]!) || 1;
  return [p[0]! / n, p[1]! / n, p[2]! / n] as unknown as Vec3;
}

/** Whether the tile's volume can lie within the cap (a direction and the cosine of its angle): its bounding sphere, seen from the center, padded. */
function meetsCap(tile: Tile, cap: { direction: Vec3; cos: number }): boolean {
  const { center, radius } = tile.volume.sphere;
  const distance = Math.hypot(center[0]!, center[1]!, center[2]!);
  if (!(distance > radius)) {
    return true;
  }
  const along =
    (center[0]! * cap.direction[0]! +
      center[1]! * cap.direction[1]! +
      center[2]! * cap.direction[2]!) /
    distance;
  const angle = Math.acos(Math.min(1, Math.max(-1, along)));
  // The sphere's angular radius from the center, as seen at its center's
  // distance: asin(r / d), padded by the flattening's skew.
  const reach = Math.asin(Math.min(1, radius / distance)) * 1.02 + 1e-4;
  return angle - reach <= Math.acos(Math.min(1, Math.max(-1, cap.cos)));
}

/**
 * The bound from a tile's resident vertices: each, through the curvilinear map's map,
 * the smallest scaled norm over the scale's span, less what the chord of a
 * triangle dips under the shell its vertices lie on (below). Undefined where
 * the curvilinear map can't map them.
 */
function* exactBound(
  tile: Tile,
  heights: TerrainHeights,
  curvilinearMap: TileCurvilinearMap,
  expired: () => boolean,
): Generator<void, number | undefined> {
  const g = tile.globe!;
  const r = g.rectangle;
  const n = heights.u.length;
  const span = heights.maximumHeight - heights.minimumHeight;
  const carto = { longitude: 0, latitude: 0, height: 0 };
  const out = new Float64Array(3);
  let lowest = Infinity;
  // In chunks of vertices, handing control back between them when the
  // call's time is spent.
  for (let from = 0; from < n; from += CHUNK) {
    const to = Math.min(n, from + CHUNK);
    const points = new Float64Array((to - from) * 3);
    for (let i = from; i < to; i++) {
      carto.longitude = r.west + (heights.u[i]! / 32767) * (r.east - r.west);
      carto.latitude = r.south + (heights.v[i]! / 32767) * (r.north - r.south);
      carto.height = heights.minimumHeight + (heights.h[i]! / 32767) * span;
      ellipsoid.cartographicToCartesian(carto, out);
      points.set(out, (i - from) * 3);
    }
    const images = curvilinearMap.images?.(points);
    if (!images) {
      return undefined;
    }
    for (let i = 0; i < to - from; i++) {
      lowest = Math.min(lowest, lowestAlong(images, i));
    }
    if (expired()) {
      yield;
    }
  }
  if (!Number.isFinite(lowest)) {
    return undefined;
  }
  // The longest triangle edge, as an angle at the body's center (an edge
  // runs at most that far along the surface), bounds how far a triangle
  // dips under the shell its vertices lie on (`keepOfEdge`).
  let edge = 0;
  const t = heights.triangles;
  const width = r.east - r.west;
  const depth = r.north - r.south;
  for (let k = 0; k + 2 < t.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = t[k + e]!;
      const b = t[k + ((e + 1) % 3)]!;
      edge = Math.max(
        edge,
        Math.hypot(
          ((heights.u[a]! - heights.u[b]!) / 32767) * width,
          ((heights.v[a]! - heights.v[b]!) / 32767) * depth,
        ),
      );
    }
    if ((k & 8191) === 0 && k > 0 && expired()) {
      yield;
    }
  }
  // The stretch along the surface and the body's flattening: a margin
  // (`CHORD_MARGIN`, in `keepOfEdge`).
  return lowest * keepOfEdge(edge);
}

/** The smallest scaled norm of image `i` over the span of scales: the norm is convex along the line, so its minimum is where the derivative vanishes, clamped. */
function lowestAlong(
  images: { at: Float64Array; delta: Float64Array; span: number },
  i: number,
): number {
  const { at, delta, span } = images;
  const ax = at[i * 3]! / RADII[0]!;
  const ay = at[i * 3 + 1]! / RADII[1]!;
  const az = at[i * 3 + 2]! / RADII[2]!;
  const dx = delta[i * 3]! / RADII[0]!;
  const dy = delta[i * 3 + 1]! / RADII[1]!;
  const dz = delta[i * 3 + 2]! / RADII[2]!;
  const d2 = dx * dx + dy * dy + dz * dz;
  let t = 0;
  if (d2 > 0 && span > 0) {
    t = Math.min(span, Math.max(0, -(ax * dx + ay * dy + az * dz) / d2));
  }
  return Math.hypot(ax + t * dx, ay + t * dy, az + t * dz);
}

/** A tile's horizon-occlusion point for an occluding ellipsoid of `radii`: from its volume's eight corners (a sphere's cube's), undefined where it can't be culled (near the center, or facing all ways). */
function occludeePoint(
  volume: TileVolume,
  radii: readonly number[],
): Vec3 | undefined {
  const corners: number[] = [];
  let center: ArrayLike<number>;
  if (volume.kind === "sphere") {
    const { center: c, radius: r } = volume.sphere;
    center = c;
    for (let i = 0; i < 8; i++) {
      corners.push(
        c[0]! + (i & 1 ? r : -r),
        c[1]! + (i & 2 ? r : -r),
        c[2]! + (i & 4 ? r : -r),
      );
    }
  } else {
    const { center: c, halfAxes: h } =
      volume.kind === "box" ? volume.obb : volume.region.obb;
    center = c;
    for (let i = 0; i < 8; i++) {
      const sx = i & 1 ? 1 : -1;
      const sy = i & 2 ? 1 : -1;
      const sz = i & 4 ? 1 : -1;
      corners.push(
        c[0]! + sx * h[0]! + sy * h[3]! + sz * h[6]!,
        c[1]! + sx * h[1]! + sy * h[4]! + sz * h[7]!,
        c[2]! + sx * h[2]! + sy * h[5]! + sz * h[8]!,
      );
    }
  }
  if (Math.hypot(center[0]!, center[1]!, center[2]!) < 0.1 * R_MIN) {
    return undefined;
  }
  return horizonCullingPointOn(radii, center, corners);
}
