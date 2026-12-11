// A world's curvilinear map context (docs/design/geometry-through-placement-review.md, increments 1 and 4): draws under an
// anchor whose route to the view's render root crosses a curvilinear map are drawn
// curvilinear. The app defines a curvilinear frame and puts the rig on it; nothing is
// set per item. Until a draw's first fit exists it is held hidden, so
// affine content never flashes; a stale fit stays drawn while a refit
// runs, within a per-frame budget.
//
// Where the route is evaluated (`CurvilinearAt`, scene/curvilinearAnchor.ts):
//
// - "vertex" (the default): per vertex, by a fit of the route over each
//   draw's bounding sphere (a lattice term of weight 1, scene/curvilinearFit.ts).
//   A globe's terrain tile under a height-scale curvilinear map (`CurvilinearMap.heightScale`)
//   is exact instead, with no fit: its vertices carry `h·n̂` and the route's
//   term is that attribute times (k − 1). Under a ceiling (`HeightScale.profile`)
//   they carry `(n̂, h)` and the term is G(h)·n̂ times (k − 1), G the lift
//   profile (shaders/heightProfile.slang); a tile's drawn volume is then its
//   region over the drawn heights, in closed form (`TileCurvilinearMap.heightRange`).
// - "anchor": once, at the draw's origin. The draw moves rigidly by the
//   route there, with the rotation of its Jacobian and no scale. An
//   anchored draw's term is an exact one-cell lattice, so it costs the
//   vertex stage what a fit does and nothing to fit.
//
// Billboards are always anchored: their placement moves the billboard's
// anchor, and its corners stay pixels on screen. Instanced draws are
// anchored per instance: each instance's origin goes through the route on
// the CPU, in slices within the frame's budget, and its matrix is rewritten
// (the instance table's, which the cull and vertex stages already read), so
// a curvilinear map costs them nothing. Point sets and instances written by the GPU (a
// `ModelPool`'s) are carried through the route by their `PointSource`'s
// frame kernel (a hidden carrier draw is fitted like any draw, and the
// kernel evaluates its lattice at each point before writing the anchor the
// cull, the quads and the pool read), not placed themselves. A point set no
// source owns is drawn at its anchor's place, affine: its cull reads
// positions the placement doesn't reach.
//
// One context per world, which every view feeds: an anchor is curvilinear by the
// route of the first view that places it across a curvilinear edge, and the
// compiled path draws each view by its own route to its own root (a program
// and its draws' records are shared, the uniforms are per view: routes.ts).
// What one draw can't do is differ between views in structure (a switch frame
// with an exaggeration for one view, the identity or a strip for another): the
// views are grouped by the shape of their route, and each group but the first
// is drawn by twins of the anchor's draws, restricted to its views by their
// view masks and curvilinear as an anchor of their own (variants.ts).
//
// A route term is evaluated at the undeformed position. Combined with a
// morph (a dual position) this is first-order: the two displacements add,
// where exact folding would carry the route through the morphed point
// (later).
import {
  curvilinearScaleOf,
  sourceScale,
  withFrozenScales,
  withScalesAt,
  withoutScales,
  type HeightScale,
  type Route,
  type CurvilinearMap,
  type CurvilinearScale,
} from "../../camera/route.ts";
import {
  drawnHeight,
  drawnHeightRange,
  drawnSlopeBound,
} from "../../camera/heightProfile.ts";
import {
  HEIGHT_NORMAL_ATTRIBUTE,
  HEIGHT_PROFILE_ATTRIBUTE,
} from "../../globe/heightNormal.ts";
import { invertAffine, mat4, multiply } from "../../math/mat4.ts";
import type { Vec3 } from "../../math/vec3.ts";
import {
  CENTER_WORD,
  FLAGS_WORD,
  INSTANCE_COUNT_WORD,
  INSTANCE_FIRST_WORD,
  INSTANCE_WORDS,
  RADIUS_WORD,
  RECORD_WORDS,
  RecordFlags,
  TRANSFORM_WORD,
  VIEW_MASK_WORD,
  readInstanceMatrix,
  writeInstance,
} from "../../render/layout.ts";
import { checkPlacement, type Placement } from "../placement.ts";
import {
  anchorCorrector,
  anchorLattice,
  correctedInstance,
  invert3,
  linearPart,
  type CurvilinearAt,
} from "../curvilinearAnchor.ts";
import {
  drawnBounds,
  routeMap,
  scaledBounds,
  scaledImage,
  type DrawnMap,
  type ScaledImage,
} from "../curvilinearBounds.ts";
import { composeBox } from "../routeBounds.ts";
import {
  affinePart,
  fitLatticeSteps,
  routeDisplacement,
} from "../curvilinearFit.ts";
import {
  CurvilinearFitCache,
  type FitJob,
  type FitSteps,
  type CurvilinearFit,
} from "../curvilinearFitCache.ts";
import { WorldCurvilinearClips } from "./curvilinearClips.ts";
import { checkTerms, termsOf } from "../curvilinearEvaluate.ts";
import {
  MAX_CURVILINEAR_TERMS,
  constantWeight,
  type CubicLattice,
  type TermWeight,
  type CurvilinearTerms,
  type WeightedTerm,
} from "../curvilinearTerms.ts";
import type { World } from "../World.ts";
import type {
  TileImages,
  TileCurvilinearMap,
  CurvilinearPoints,
} from "../../streaming/tileCurvilinearMap.ts";
import { setPlacement } from "./placements.ts";
import { WorldRoutes, type RoutedAnchor } from "./routes.ts";
import { drawMatrix } from "./transforms.ts";
import type { DrawHandle, TransformHandle } from "./types.ts";
import { IDENTITY_SLOT, partitionViews, WorldVariants } from "./variants.ts";

/** What a world's curvilinear maps read of one view: the routes of its anchors placed across a curvilinear edge, to its own render root. */
export interface CurvilinearView {
  /** The view's id: the position of its bit in view masks (`Engine.viewBit`). */
  readonly id: number;
  /** The routes by anchor slot (`View.anchorRoutes`). */
  readonly routes: ReadonlyArray<Route | undefined>;
}

/** What `WorldCurvilinearMaps.mirror` last carried from a draw to its twin (`WorldVariants`), to carry only what changed. */
export interface MirrorMemo {
  hidden?: boolean;
  user?: Placement | CurvilinearTerms;
  choice?: object;
  height?: object;
}

/** What a frame's fits may cost by default, ms (`Engine.curvilinearBudgetMs`). */
export const CURVILINEAR_BUDGET_MS = 4;

/** The tolerance's floor, m: a fit is never asked to beat a millimeter. */
const TOLERANCE_FLOOR = 1e-3;

/** What a fit hears of the tile's geometric error: `geometricError / 64`, 0.25 px at a 16 px threshold. */
const GEOMETRIC_ERROR_SHARE = 1 / 64;

/** One curvilinear anchor: its route, and what its draws' fits were made for. */
interface AnchorCurvilinearMap {
  route: Route;
  /** The real slot of the anchor: this curvilinear map's own key, or for a per-view variant of it (`variants.ts`) the slot its draws are under. */
  readonly source: number;
  /** The views that draw the anchor by this route (all that cross a curvilinear edge, or those of one shape of route): the first is the one its route is made from. */
  views: readonly CurvilinearView[];
  /**
   * Names the fits this route's draws need: it changes when the curvilinear maps'
   * revisions or the scales a fit follows do, and comes back when they do. The
   * same for two routes whose displacements are the same, whatever their
   * roots.
   */
  stamp: number;
  /** Names what a fit's displacement is made of apart from the stamp's revisions and scales: its curvilinear maps and the affine steps before the last of them. The cache's variant. */
  shape: number;
  /** What a fit depends on: its curvilinear maps and the affine steps before the last of them, and the revisions the curvilinear maps had. */
  signature: {
    curvilinearMaps: CurvilinearMap[];
    inverse: boolean[];
    prefix: number[];
    revisions: number[];
  };
  /** The matrix the anchor is placed by: the route's affine steps composed. */
  affine: Float64Array;
  /** The single scaled curvilinear map's parameter, when one fit of its unit displacement serves every scale. */
  linear: CurvilinearScale | undefined;
  /** What a fit runs on: the unit route when `linear`, else the route with its scales as they were at `stamp`. */
  fitRoute: Route;
  /** The scales of the route's scaled curvilinear maps at `stamp`, in step order (refit mode). */
  scales: number[];
  /**
   * Changes when the route's displacement or a scale does, which an anchored
   * draw is evaluated for (its rotation isn't linear in a scale, so a slider
   * redoes it: one route evaluation a draw, with no fit). Named like `stamp`.
   */
  pointStamp: number;
  /** The route with its scales as they were at `pointStamp`: what anchored draws are evaluated on. */
  pointRoute: Route;
  /** The route is one height-scale curvilinear map then affine steps: terrain carrying `h·n̂` is exaggerated exactly. */
  height: HeightScale | undefined;
  /** The route compiled (scene/world/routes.ts), when every curvilinear map has a curvilinear spec the compiler takes: draws it can serve are routed, not fitted. Reflects the last `frame`. */
  routed: RoutedAnchor | undefined;
}

/** What a draw is: a mesh drawn once, a billboard (placed at its anchor), or instances (each placed by its own origin). */
type DrawKind = "mesh" | "billboard" | "instances";

/** An instanced draw's matrices as they were before the route moved them, and where the pass over them is. */
interface InstanceState {
  /** The instances' own matrices (column-major 4×4, float32), as the application wrote them. */
  base: Float32Array;
  /** The next instance a pass moves, and the anchor stamp it moves them for. */
  next: number;
  stamp: number;
  /** The draw's matrix to its anchor, and its linear part's inverse, for the pass. */
  readonly matrix: Float64Array;
}

/** One draw under a curvilinear anchor. */
interface DrawCurvilinearMap {
  readonly index: number;
  readonly generation: number;
  readonly slot: number;
  readonly kind: DrawKind;
  /** The cache's key for the draw's fit: it changes with `at`, so a fit of the other kind is never taken. */
  key: string;
  /** What the draw asked (`World.setCurvilinearAt`); a billboard or an instanced draw is anchored whatever it asked. */
  choice: CurvilinearAt;
  /** The transform whose origin an anchored draw moves about: its own when undefined. */
  origin: TransformHandle | undefined;
  /** Hidden since it was found, until its first fit lands. */
  held: boolean;
  /** Whether the draw asked to be hidden (`World.setVisible`). */
  userHidden: boolean;
  /** What the draw is placed by of its own (an item's dual position), besides the route. */
  user: Placement | CurvilinearTerms | undefined;
  /** The lattice drawn now (a fit or an anchored draw's), if the route's term is one. */
  applied: CubicLattice | undefined;
  /** The route's term drawn now and its weight: `applied`, or terrain's exact `h·n̂`. */
  routeTerm: WeightedTerm | undefined;
  /** The route's term is terrain's exact height term: nothing was fitted. */
  exact: boolean;
  /** The draw is drawn by its anchor's compiled route (scene/world/routes.ts): nothing was fitted. */
  routed: boolean;
  /** An instanced draw's moves. */
  readonly instances: InstanceState | undefined;
  /** The anchor stamp whose fit is requested, and the one `applied` is for (−1: an older one). */
  requested: number;
  /** The route stamp the draw was last asked its term at: a later ask is a refit, a placing again or a move. */
  askedStamp: number | undefined;
  appliedStamp: number;
  /** The draw's matrix to its anchor when its fit was requested. */
  readonly matrix: Float64Array;
  /** Where an anchored draw's origin was when its term was requested, in its anchor's coordinates. */
  readonly originAt: Float64Array;
}

/** What `WorldCurvilinearMaps.status` says of a draw. */
export interface DrawCurvilinearMapStatus {
  /** The route that places the draw's anchor. */
  readonly route: Route;
  /** "fitted": drawn at the current fit; "stale": an older fit is drawn while a refit runs; "pending": hidden until its first fit. An instanced draw is "fitted" once every instance has been moved by the current route. */
  readonly state: "fitted" | "stale" | "pending";
  /** Where the route is evaluated for the draw (`CurvilinearAt`). */
  readonly at: CurvilinearAt;
  /** Terrain drawn by its exact height term, with no fit. */
  readonly exact: boolean;
  /** Drawn by its anchor's compiled route (the transform graph's), with no fit. */
  readonly routed: boolean;
}

/**
 * What the world's curvilinear maps have done (`World.curvilinearStats`; provisional): the
 * counts since the world was made, and how its curvilinear draws stand now.
 */
export interface CurvilinearStats {
  /** Per-vertex fits made: one for each tile or draw as it first appears under a curvilinear map. The slider adds none (one fit of the unit displacement serves every scale). */
  readonly fitsRun: number;
  /** Per-vertex fits asked for a draw already fitted, because its route changed (the curvilinear map itself did, or a scale that can't be fitted once). */
  readonly refits: number;
  /** Anchored draws (billboards, a model kept upright) placed: one route evaluation each, not a fit. */
  readonly placed: number;
  /** Anchored or instanced draws placed again by a route change or a slider move. */
  readonly replaced: number;
  /** Draws asked for again with their route as it was: their transform moved, or `setCurvilinearAt` changed where they are placed. A fit or a placing, by the draw's kind. */
  readonly moved: number;
  /** Fits asked for and not yet run. */
  readonly pending: number;
  /** The draws under a curvilinear anchor, by how they stand: "exact" is terrain drawn by its height term with no fit (also counted in its fitted, stale or pending state). */
  readonly draws: {
    readonly total: number;
    readonly fitted: number;
    readonly stale: number;
    readonly pending: number;
    readonly exact: number;
    /** Drawn by a compiled route: counted in its fitted, stale or pending state too. */
    readonly routed: number;
  };
  /**
   * Where the views of one anchor reach it by routes of different shape
   * (a switch frame): the groups of views by shape, and the twin draws that
   * show the others' views their own route (zero without such a split).
   */
  readonly variants: { readonly groups: number; readonly draws: number };
}

/** The height a terrain tile's `h·n̂` was made on, and the most it holds (`World.setDrawHeightNormal`). */
export interface HeightNormalInfo {
  readonly radii: readonly [number, number, number];
  /** The longest `h·n̂`, or with `profile` the largest |h|, m. */
  readonly maxDistance: number;
  /** The tile carries `(n̂, h)` (`HEIGHT_PROFILE_ATTRIBUTE`), for a height profile (`HeightScale.profile`), not `h·n̂`. */
  readonly profile?: true;
}

/** Instances moved per check of the clock, and at least per frame. */
const INSTANCE_CHUNK = 256;

/** A draw a compiled route serves is requested at this plus the route's id: stamps from `#name` count up from 1 and never reach it. */
const ROUTED_STAMP = 2 ** 30;

/** The shapes of route a draw's fits are kept for. */
const SHAPES_PER_DRAW = 4;

/** Names kept for shapes and versions; past it they are dropped, and fits are made again rather than reused. */
const MAX_NAMES = 4096;

/** A scale without a range is bounded in buckets of this many to the unit: its drawn volumes are made for the bucket's two ends. */
const SCALE_BUCKETS = 64;

/**
 * A scale with a range is bounded in this many buckets over it, the same
 * way. Selection's drawn volumes hold for the whole bucket the value is in,
 * not the whole range: at the range's top a tile's screen-space error is
 * stretched by the most the curvilinear map can do, which, held for a slider at the
 * bottom, has the tileset refine and load far past what is drawn.
 */
const RANGE_BUCKETS = 16;

/** A scaled curvilinear map's bucket now: a key for it, and the ends of the values it holds for. */
function scaleBucket(curvilinearMap: CurvilinearMap): {
  key: string;
  low: number;
  high: number;
} {
  const value = curvilinearScaleOf(curvilinearMap);
  const range = curvilinearMap.scale!.range;
  if (range && value >= range[0] && value <= range[1]) {
    const span = range[1] - range[0];
    if (!(span > 0)) {
      return { key: "r", low: range[0], high: range[1] };
    }
    const bucket = Math.min(
      RANGE_BUCKETS - 1,
      Math.floor(((value - range[0]) / span) * RANGE_BUCKETS),
    );
    return {
      key: `r${bucket}`,
      low: range[0] + (span * bucket) / RANGE_BUCKETS,
      high: range[0] + (span * (bucket + 1)) / RANGE_BUCKETS,
    };
  }
  const bucket = Math.floor(value * SCALE_BUCKETS);
  return {
    key: String(bucket),
    low: bucket / SCALE_BUCKETS,
    high: (bucket + 1) / SCALE_BUCKETS,
  };
}

/** What selection reads of one curvilinear anchor (`World.tileCurvilinearMap`): drawn bounds from its route, remade when the route or a scale's bucket changes. */
class AnchorTileCurvilinearMap implements TileCurvilinearMap {
  version = 0;
  scaleVersion = 0;
  #key = "";
  #identity = "";
  #maps: DrawnMap[] = [];
  /**
   * A route of one scaled curvilinear map among affine steps is affine in the scale: its
   * map at scale 0 and at scale 1, from which the bounds for any interval of
   * the scale follow (`scaledImage`), so a slider that crosses a bucket
   * remakes no tile's map evaluations.
   */
  #affine: { base: DrawnMap; full: DrawnMap } | undefined;
  /** The scale values the drawn volumes hold for (the bucket the value is in). */
  #low = 0;
  #high = 1;
  /** The route's height profile and the multipliers it holds for (the bucket's ends), when the route is one (`heightRange`). */
  #profile: { height: HeightScale; low: number; high: number } | undefined;

  constructor(private readonly curvilinearMaps: WorldCurvilinearMaps) {}

  get fitVersion(): number {
    return this.curvilinearMaps.fitVersion;
  }

  bounds(points: ArrayLike<number>, spacing?: number): CurvilinearPoints {
    try {
      const affine = this.#affine;
      if (affine) {
        const image = scaledImage(affine.base, affine.full, points, spacing);
        return { ...scaledBounds(image, this.#low, this.#high), image };
      }
      return drawnBounds(this.#maps, points, spacing);
    } catch {
      // A map undefined at a sample (a height curvilinear map at the body's center,
      // which a hemisphere's box reaches): not finite, so the volume stays
      // where it is (`tileCurvilinearMap.ts` carried).
      return {
        center: [NaN, NaN, NaN] as unknown as CurvilinearPoints["center"],
        radius: NaN,
        sigmaMin: NaN,
        sigmaMax: NaN,
        secondDerivative: NaN,
      };
    }
  }

  images(points: ArrayLike<number>): TileImages | undefined {
    const count = Math.floor(points.length / 3);
    const affine = this.#affine;
    const maps = affine ? [affine.base, affine.full] : this.#maps;
    if (maps.length === 0) {
      return undefined;
    }
    const first = new Float64Array(count * 3);
    const second = new Float64Array(count * 3);
    const at = new Float64Array(3);
    const out = new Float64Array(3);
    try {
      for (let m = 0; m < Math.min(2, maps.length); m++) {
        const into = m === 0 ? first : second;
        for (let i = 0; i < count; i++) {
          at[0] = points[i * 3]!;
          at[1] = points[i * 3 + 1]!;
          at[2] = points[i * 3 + 2]!;
          maps[m]!(at, out);
          into.set(out, i * 3);
        }
      }
    } catch {
      return undefined;
    }
    if (maps.length === 1) {
      return { at: first, delta: new Float64Array(count * 3), span: 0 };
    }
    const delta = new Float64Array(count * 3);
    for (let i = 0; i < delta.length; i++) {
      delta[i] = second[i]! - first[i]!;
    }
    if (affine) {
      // Image at scale s is base + s·(full − base), s in [low, high].
      for (let i = 0; i < first.length; i++) {
        first[i] = first[i]! + this.#low * delta[i]!;
      }
      return { at: first, delta, span: this.#high - this.#low };
    }
    return { at: first, delta, span: 1 };
  }

  /** The route's own error exponent: the smallest `CurvilinearMap.lodExponent` any of its curvilinear maps sets (the most permissive node wins); undefined where none does. */
  get lodExponent(): number | undefined {
    let out: number | undefined;
    for (const step of this.#route?.steps ?? []) {
      if (
        step.kind === "curvilinear" &&
        step.curvilinearMap.lodExponent !== undefined
      ) {
        out = Math.min(out ?? 1, step.curvilinearMap.lodExponent);
      }
    }
    return out;
  }

  /** Present while the route is a height profile: drawn heights in closed form (`TileCurvilinearMap.heightRange`). */
  get heightRange(): TileCurvilinearMap["heightRange"] {
    const profile = this.#profile;
    if (!profile) {
      return undefined;
    }
    return (min, max) => {
      const { height, low, high } = profile;
      // A plain height scale is the profile with no ceiling: h' = base + k (h − base).
      const { ceiling, band } = height.profile ?? {
        ceiling: Infinity,
        band: 1,
      };
      const base = height.baseHeight ?? 0;
      const [lo, hi] = drawnHeightRange(
        min,
        max,
        low,
        high,
        base,
        ceiling,
        band,
      );
      const r = height.radii;
      // (R + h′) / (R + h) along the surface; dh′/dh along the normal.
      const horizontal =
        (Math.max(...r) + Math.max(hi, max)) /
        (Math.min(...r) + Math.min(min, lo));
      return {
        min: lo,
        max: hi,
        sigmaMax: Math.max(horizontal, drawnSlopeBound(low, high)),
        slopeMax: Math.max(
          ...[low, high].flatMap((k) =>
            [min, max].map((h) => drawnHeight(h, k, base, ceiling, band)[1]),
          ),
        ),
      };
    };
  }

  box(
    center: ArrayLike<number>,
    axes: ArrayLike<number>,
  ): { center: Vec3; axes: Float64Array; sigmaMax: number } | undefined {
    const route = this.#route;
    if (!route) {
      return undefined;
    }
    if (this.#afterRoute !== route) {
      this.#afterRoute = route;
      this.#after = invertAffine(mat4(), affinePart(route));
    }
    try {
      return composeBox(route, this.#after, this.#spans, center, axes);
    } catch {
      // A step undefined at the center: sampled, as ever.
      return undefined;
    }
  }

  rebound(image: object): CurvilinearPoints {
    return {
      ...scaledBounds(image as ScaledImage, this.#low, this.#high),
      image,
    };
  }

  fitError(draws: readonly DrawHandle[]): number {
    return this.curvilinearMaps.fitError(draws, this.#route);
  }

  #route: Route | undefined;
  /** The height scale's own scale value at the last `refresh`; NaN without one. */
  #exact = NaN;
  #afterRoute: Route | undefined;
  #after: Float64Array | undefined;
  /** Each scaled curvilinear map's bucket now: the span its scale holds over. */
  #spans = new Map<CurvilinearMap, { low: number; high: number }>();

  /** Whether the route is one height-scale curvilinear map (with a profile or not) then affine steps, and the multipliers its bucket holds. */
  #setProfile(
    route: Route,
    buckets: ReadonlyMap<CurvilinearMap, { low: number; high: number }>,
  ): void {
    const height = heightScaleOf(route);
    if (!height) {
      this.#profile = undefined;
      return;
    }
    const curvilinearMap = (
      route.steps[0] as { curvilinearMap: CurvilinearMap }
    ).curvilinearMap;
    const bucket = buckets.get(curvilinearMap);
    const k = (s: number) => 1 + s * (height.factor - 1);
    // The closed-form range takes the scale's exact value now, not its
    // bucket's ends: the bucket saves sampled maps, and this is arithmetic.
    const exact = curvilinearMap.scale ? curvilinearScaleOf(curvilinearMap) : 1;
    const a = k(Number.isFinite(exact) ? exact : bucket ? bucket.low : 1);
    const b = k(Number.isFinite(exact) ? exact : bucket ? bucket.high : 1);
    this.#profile = {
      height,
      low: Math.min(a, b),
      high: Math.max(a, b),
    };
  }

  /**
   * Remakes the maps when the anchor's route changed or a scaled curvilinear map
   * left its bucket: the map to the anchor's coordinates (`A⁻¹ · route`,
   * `A` its place), at the ends of each scale's bucket (`scaleBucket`). With
   * several scales the ends are taken together: an estimate. A route that is
   * affine in its one scale keeps its maps across buckets, and `scaleVersion`
   * says the bucket moved.
   */
  refresh(route: Route, stamp: number): void {
    this.#route = route;
    // The height scale's exact value moves the closed-form ranges inside a
    // bucket: the drawn volumes are made again (`scaleVersion`).
    const hs = heightScaleOf(route);
    const exactNow = hs
      ? curvilinearScaleOf(
          (route.steps[0] as { curvilinearMap: CurvilinearMap }).curvilinearMap,
        )
      : NaN;
    const exactMoved =
      exactNow !== this.#exact &&
      !(Number.isNaN(exactNow) && Number.isNaN(this.#exact));
    this.#exact = exactNow;
    const parts: string[] = [`${stamp}`];
    const buckets = new Map<
      CurvilinearMap,
      { key: string; low: number; high: number }
    >();
    for (const s of route.steps) {
      if (s.kind === "curvilinear" && s.curvilinearMap.scale) {
        const bucket = scaleBucket(s.curvilinearMap);
        parts.push(bucket.key);
        buckets.set(s.curvilinearMap, bucket);
      }
    }
    this.#spans = buckets;
    const only = route.steps.find(
      (s) => s.kind === "curvilinear" && s.curvilinearMap.scale,
    );
    const affine =
      buckets.size === 1 &&
      only?.kind === "curvilinear" &&
      !only.inverse &&
      route.steps.every((s) => s === only || s.kind === "affine");
    const identity = affine ? `${stamp}:a` : parts.join(":");
    const key = affine ? `${identity}:${parts[1]}` : identity;
    if (key === this.#key) {
      if (exactMoved && this.#profile) {
        this.#setProfile(route, buckets);
        this.scaleVersion++;
      }
      return;
    }
    this.#key = key;
    this.#setProfile(route, buckets);
    if (affine) {
      const bucket = buckets.get(only.curvilinearMap)!;
      this.#low = bucket.low;
      this.#high = bucket.high;
      this.scaleVersion++;
      if (identity === this.#identity) {
        return;
      }
      this.#identity = identity;
      this.version++;
      const after = invertAffine(mat4(), affinePart(route));
      this.#maps = [];
      this.#affine = {
        base: routeMap(
          withScalesAt(route, () => 0),
          after,
        ),
        full: routeMap(
          withScalesAt(route, () => 1),
          after,
        ),
      };
      return;
    }
    this.#identity = identity;
    this.#affine = undefined;
    this.version++;
    const after = invertAffine(mat4(), affinePart(route));
    if (parts.length === 1) {
      this.#maps = [routeMap(route, after)];
      return;
    }
    const end = (high: boolean) => (curvilinearMap: CurvilinearMap) => {
      const bucket = buckets.get(curvilinearMap)!;
      return high ? bucket.high : bucket.low;
    };
    this.#maps = [
      routeMap(withScalesAt(route, end(false)), after),
      routeMap(withScalesAt(route, end(true)), after),
    ];
  }
}

export class WorldCurvilinearMaps {
  /**
   * Fits by draw and route shape. Entries leave with their draws
   * (`drawRemoved`), so no cap evicts a fit a draw still waits for; a draw
   * keeps the last few shapes it was fitted for, to come back to.
   */
  readonly cache = new CurvilinearFitCache(2 ** 30, SHAPES_PER_DRAW);
  readonly #anchors = new Map<number, AnchorCurvilinearMap>();
  readonly #tileCurvilinearMaps = new Map<number, AnchorTileCurvilinearMap>();
  /** Goes up when a draw's fit is drawn or forgotten (`TileCurvilinearMap.fitVersion`). */
  fitVersion = 0;
  readonly #draws = new Map<number, DrawCurvilinearMap>();
  /** Draws whose current fit is not yet drawn. */
  readonly #waiting = new Set<number>();
  /** Tiles' geometric errors by draw index, for the fit's tolerance. */
  readonly #errors = new Map<number, number>();
  /** What draws asked of `World.setCurvilinearAt`, by draw index. */
  readonly #choices = new Map<
    number,
    {
      generation: number;
      at: CurvilinearAt;
      origin: TransformHandle | undefined;
    }
  >();
  /** Terrain tiles' `h·n̂` by draw index (`setHeightNormal`). */
  readonly #heightNormals = new Map<
    number,
    { generation: number; info: HeightNormalInfo }
  >();
  /** Draws whose instances the GPU writes (`markGpuInstances`), by draw index. */
  readonly #gpuInstanced = new Map<number, number>();
  /** Point meshes a PointSource owns (markSourced). */
  readonly #sources = new Set<number>();
  /** Warned of already: a message is said once. */
  readonly #said = new Set<string>();
  /** The last frame's report, for what is said between frames. */
  #report: ((message: string) => void) | undefined;
  /** Instanced draws with a pass over their instances under way. */
  readonly #instancePasses = new Set<number>();
  /** Draws let go of when their anchor stopped being curvilinear, with what their fits were made for: a fit is taken up again only if the draw is as it was. */
  readonly #released = new Map<
    number,
    {
      generation: number;
      key: string;
      matrix: Float64Array;
      origin: Float64Array;
      fits: CurvilinearFit[];
    }
  >();
  /** Names for route shapes and versions (`#name`). */
  readonly #names = new Map<string, number>();
  #clock = 0;
  #transformRevision = -1;
  readonly #scratch = new Float64Array(16);
  /** A curvilinear clip's field on the draws' lattices (curvilinearClips.ts). */
  readonly curvilinearClips: WorldCurvilinearClips;
  /** Compiled routes: the draws they draw instead of fits (routes.ts). */
  readonly routes: WorldRoutes;
  /** Routed draws waiting for their block and pipelines. */
  readonly #routedWaiting = new Set<number>();
  /** Per-view variants of draws where views reach an anchor by routes of different shape (variants.ts). */
  readonly variants: WorldVariants;

  constructor(private readonly world: World) {
    this.curvilinearClips = new WorldCurvilinearClips(
      world,
      (index) => this.#errors.get(index) ?? 0,
    );
    this.routes = new WorldRoutes(world);
    this.variants = new WorldVariants(world, this);
  }

  /** Fits queued and not yet run. */
  get pending(): number {
    return this.cache.pending;
  }

  readonly #counts = {
    fitsRun: 0,
    refits: 0,
    placed: 0,
    replaced: 0,
    moved: 0,
  };

  /** Draws drawn curvilinear now. */
  get size(): number {
    return this.#draws.size;
  }

  /** Whether any anchor is placed across a curvilinear map. */
  get active(): boolean {
    return this.#anchors.size > 0;
  }

  /** The tile's geometric error (m), which sets the tolerance of the draw's fit: `max(1 mm, error / 64)`. */
  setGeometricError(handle: DrawHandle, error: number): void {
    if (!this.world.hasDraw(handle)) {
      return;
    }
    if (Number.isFinite(error) && error > 0) {
      this.#errors.set(handle.index, error);
    } else {
      this.#errors.delete(handle.index);
    }
  }

  /** @internal A twin draws the same mesh on the same transform: the same tolerance. */
  inherit(source: DrawHandle, twin: DrawHandle): void {
    const error = this.#errors.get(source.index);
    if (error !== undefined) {
      this.#errors.set(twin.index, error);
    }
  }

  /**
   * Where the route is evaluated for the draw (`CurvilinearAt`): `"vertex"` by
   * default, `"anchor"` to keep its shape, moving it rigidly by the route at
   * `origin`'s origin (the transform's own when undefined). Billboards and
   * instanced draws are anchored whatever is asked. A draw not under a curvilinear
   * anchor remembers it. Changing it refits the draw.
   */
  setCurvilinearAt(
    handle: DrawHandle,
    at: CurvilinearAt,
    origin?: TransformHandle,
  ): void {
    if (!this.world.hasDraw(handle)) {
      return;
    }
    if (at !== "vertex" && at !== "anchor") {
      throw new RangeError(
        `setCurvilinearAt: "${String(at)}" is not "vertex" or "anchor".`,
      );
    }
    const before = this.#choices.get(handle.index);
    if (
      before?.generation === handle.generation &&
      before.at === at &&
      before.origin === origin
    ) {
      return;
    }
    if (at === "vertex" && origin === undefined) {
      this.#choices.delete(handle.index);
    } else {
      this.#choices.set(handle.index, {
        generation: handle.generation,
        at,
        origin,
      });
    }
    const d = this.#state(handle);
    if (d) {
      d.choice = at;
      d.origin = origin;
      this.#rekey(handle.index, d);
    }
  }

  /** What the draw asked of `setCurvilinearAt` (`"vertex"` unless it asked otherwise), and what it is drawn as: a billboard or an instanced draw is anchored. */
  curvilinearAt(
    handle: DrawHandle,
  ): { choice: CurvilinearAt; effective: CurvilinearAt } | undefined {
    if (!this.world.hasDraw(handle)) {
      return undefined;
    }
    const choice = this.#choiceOf(handle.index, handle.generation).at;
    const d = this.#state(handle);
    return { choice, effective: d ? effectiveAt(d.kind, d.choice) : choice };
  }

  /**
   * @internal A terrain tile's draw carries `h·n̂` per vertex
   * (`HEIGHT_NORMAL_ATTRIBUTE`) made on the ellipsoid `radii`, and none of
   * them is longer than `maxDistance`: under a height-scale curvilinear map on the same
   * ellipsoid it is exaggerated exactly, with no fit.
   */
  setHeightNormal(handle: DrawHandle, info: HeightNormalInfo): void {
    if (!this.world.hasDraw(handle)) {
      return;
    }
    this.#heightNormals.set(handle.index, {
      generation: handle.generation,
      info,
    });
    const d = this.#state(handle);
    if (d && d.requested >= 0) {
      d.requested = -1;
    }
  }

  /**
   * The height-scale curvilinear map that places the anchor in `slot`, if its route is
   * one: a globe there wants its tiles to carry `h·n̂`. Reflects the last
   * `frame`.
   */
  heightScaleAt(slot: number): HeightScale | undefined {
    return this.#anchors.get(slot)?.height;
  }

  /** @internal Says `message` once (to the last frame's report), whatever the draws that make it say it. */
  say(key: string, message: string): void {
    this.#say(key, message);
  }

  /**
   * @internal Carries what the curvilinear maps hold of a draw to its twin (variants.ts),
   * as far as it changed since `memo`: its visibility as the application set
   * it, its own placement, where its route is evaluated, and terrain's
   * `h·n̂`.
   */
  mirror(source: DrawHandle, twin: DrawHandle, memo: MirrorMemo): void {
    const d = this.#state(source);
    const own = this.world.scene.drawPlacements[source.index];
    const hidden = d
      ? d.userHidden
      : (this.world.draws.recordsU32[
          source.index * RECORD_WORDS + FLAGS_WORD
        ]! &
          RecordFlags.hidden) !==
        0;
    if (memo.hidden !== hidden) {
      memo.hidden = hidden;
      this.world.setVisible(twin, !hidden);
    }
    const choice = this.#choices.get(source.index);
    if (memo.choice !== choice) {
      memo.choice = choice;
      this.setCurvilinearAt(
        twin,
        choice?.generation === source.generation ? choice.at : "vertex",
        choice?.origin,
      );
    }
    const height = this.#heightNormals.get(source.index);
    if (height && memo.height !== height) {
      memo.height = height;
      if (height.generation === source.generation) {
        this.setHeightNormal(twin, height.info);
      }
    }
    const user = d ? d.user : (own?.placement ?? own?.terms);
    if (memo.user !== user) {
      memo.user = user;
      try {
        if (!this.setUser(twin, user)) {
          setPlacement(this.world, twin, user);
        }
      } catch (error) {
        this.#say(
          `variants:placement:${twin.index}`,
          `curvilinear map: a draw's own placement could not be carried to its variant for another view's route: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /**
   * @internal The point set is a `PointSource`'s: its frame kernel carries
   * the points through the route, so the draws of the set are not placed.
   */
  markSourced(mesh: { readonly id: number }): void {
    this.#sources.add(mesh.id);
  }

  /**
   * @internal The draw's instances are written by the GPU (a `ModelPool`'s):
   * they are placed by their source's frame kernel (`markSourced`), which
   * writes the anchors the pool reads, so the draw itself is not.
   */
  markGpuInstances(handle: DrawHandle): void {
    if (!this.world.hasDraw(handle)) {
      return;
    }
    this.#gpuInstanced.set(handle.index, handle.generation);
    // Found already (its anchor was curvilinear as it was added): given back.
    const d = this.#state(handle);
    if (d) {
      this.#draws.delete(handle.index);
      this.#waiting.delete(handle.index);
      this.#instancePasses.delete(handle.index);
      this.cache.forget(d.key);
      if (d.instances) {
        this.#restoreInstances(handle.index, d);
      }
      this.#setHidden(handle.index, d.userHidden);
    }
  }

  /**
   * @internal `World.setInstance` wrote instance `instance` of the draw: it
   * is the application's matrix again, so the route moves it afresh.
   */
  instanceChanged(handle: DrawHandle, instance: number): void {
    const d = this.#state(handle);
    const state = d?.instances;
    if (!d || !state || instance >= state.base.length / 16) {
      return;
    }
    const slot =
      this.world.draws.recordsU32[
        handle.index * RECORD_WORDS + INSTANCE_FIRST_WORD
      ]! + instance;
    const m = readInstanceMatrix(
      this.world.draws.instances.f32,
      slot,
      new Float64Array(16),
    );
    for (let k = 0; k < 16; k++) {
      state.base[instance * 16 + k] = m[k]!;
    }
    // A pass under way moves it when it gets there; one that has been past it
    // moves it again now.
    if (instance >= state.next) {
      return;
    }
    const anchor = this.#anchors.get(d.slot);
    if (anchor) {
      this.#moveInstances(handle.index, d, anchor, instance, instance + 1);
    }
  }

  /**
   * What selection reads of the anchor in `slot` (0: the world's root) for
   * the view `viewId` (any view's when absent), when its route crosses a
   * curvilinear map: the drawn bounds of volumes and the stretch of errors. Undefined
   * for an anchor placed rigidly. Where the world's views reach the anchor by
   * routes of different shape (variants.ts), each view's selection runs on its
   * own route's map. Reflects the last `frame`.
   */
  tileCurvilinearMap(
    slot: number,
    viewId?: number,
  ): TileCurvilinearMap | undefined {
    const key =
      viewId === undefined ? slot : this.variants.keyFor(slot, viewId);
    const anchor = key === undefined ? undefined : this.#anchors.get(key);
    if (key === undefined || !anchor) {
      if (key !== undefined) {
        this.#tileCurvilinearMaps.delete(key);
      }
      return undefined;
    }
    let curvilinearMap = this.#tileCurvilinearMaps.get(key);
    if (!curvilinearMap) {
      curvilinearMap = new AnchorTileCurvilinearMap(this);
      this.#tileCurvilinearMaps.set(key, curvilinearMap);
    }
    curvilinearMap.refresh(anchor.route, anchor.stamp);
    return curvilinearMap;
  }

  /** The worst error (m) of the fits now drawn for `draws` against their route, and of their curvilinear clips' fields; 0 where none is drawn. */
  fitError(draws: readonly DrawHandle[], route?: Route): number {
    let worst = 0;
    for (const source of draws) {
      const handle = route ? this.variants.drawFor(source, route) : source;
      const applied = this.#state(handle)?.applied;
      // A failed fit is drawn as no curvilinear map: its bound is a sentinel.
      if (applied && applied.errorBound < Number.MAX_VALUE) {
        worst = Math.max(worst, applied.errorBound);
      }
      if (this.world.hasDraw(handle)) {
        worst = Math.max(worst, this.curvilinearClips.errorOf(handle.index));
      }
    }
    return worst;
  }

  /**
   * Counts a draw asked for its term again: by a changed route stamp (a
   * refit, or for an anchored or instanced draw, placing it again), or with
   * the route as it was (`moved`: its transform moved, or it was set to be
   * placed elsewhere).
   */
  #countAsk(d: DrawCurvilinearMap, stamp: number, anchored: boolean): void {
    const before = d.askedStamp;
    d.askedStamp = stamp;
    if (before === undefined) {
      return;
    }
    const stats = this.#counts;
    if (before === stamp) {
      stats.moved++;
    } else if (anchored) {
      stats.replaced++;
    } else {
      stats.refits++;
    }
  }

  /** How a draw's term stands: drawn at the current one, at an older one, or not yet. */
  #stateOf(d: DrawCurvilinearMap): DrawCurvilinearMapStatus["state"] {
    const drawn = d.instances
      ? d.appliedStamp >= 0
      : d.routeTerm !== undefined || d.routed;
    return d.appliedStamp === d.requested && drawn
      ? "fitted"
      : drawn
        ? "stale"
        : "pending";
  }

  /** The work done for curvilinear draws, and how they stand (`World.curvilinearStats`). */
  stats(): CurvilinearStats {
    const draws = {
      total: 0,
      fitted: 0,
      stale: 0,
      pending: 0,
      exact: 0,
      routed: 0,
    };
    for (const d of this.#draws.values()) {
      draws.total++;
      draws[this.#stateOf(d)]++;
      if (d.exact) {
        draws.exact++;
      }
      if (d.routed) {
        draws.routed++;
      }
    }
    return {
      ...this.#counts,
      pending: this.cache.pending,
      draws,
      variants: this.variants.stats,
    };
  }

  /** How the draw is curvilinear and where its fit is, if it is. */
  status(handle: DrawHandle): DrawCurvilinearMapStatus | undefined {
    const d = this.#state(handle);
    const route = d && this.#anchors.get(d.slot)?.route;
    if (!d || !route) {
      return undefined;
    }
    return {
      route,
      state: this.#stateOf(d),
      at: effectiveAt(d.kind, d.choice),
      exact: d.exact,
      routed: d.routed,
    };
  }

  /** A draw was added: hidden at once when its anchor is curvilinear, before any frame can draw it. */
  drawAdded(handle: DrawHandle): void {
    this.curvilinearClips.drawAdded(handle);
    if (this.#anchors.size === 0) {
      return;
    }
    this.#register(handle.index, handle.generation);
    this.variants.drawAdded(handle);
  }

  /** A draw is being removed: its fit is forgotten. */
  drawRemoved(handle: DrawHandle): void {
    this.variants.drawRemoved(handle);
    this.curvilinearClips.drawRemoved(handle);
    this.#errors.delete(handle.index);
    this.#choices.delete(handle.index);
    this.#heightNormals.delete(handle.index);
    this.#gpuInstanced.delete(handle.index);
    this.#released.delete(handle.index);
    for (const at of ["vertex", "anchor"]) {
      this.cache.forget(`${handle.index}:${handle.generation}:${at}`);
    }
    const d = this.#draws.get(handle.index);
    this.routes.forget(handle.index);
    this.#routedWaiting.delete(handle.index);
    if (d) {
      this.fitVersion++;
      this.#draws.delete(handle.index);
      this.#waiting.delete(handle.index);
    }
  }

  /**
   * `World.setPlacement` for a draw drawn curvilinear: its own placement is kept
   * and combined with the route's term. True when it took it (the draw is
   * curvilinear); false leaves it to the world.
   */
  setUser(
    handle: DrawHandle,
    placement: Placement | CurvilinearTerms | undefined,
  ): boolean {
    const d = this.#state(handle);
    if (!d) {
      return false;
    }
    if (d.kind !== "mesh" && placement !== undefined) {
      throw new Error(
        d.kind === "billboard"
          ? "setPlacement: a billboard or point draw's positions are offsets on screen; it has no per-vertex placement."
          : "setPlacement: an instanced draw has no per-vertex placement: it would move a mesh's vertices before each instance's matrix, and not the instances.",
      );
    }
    let user: Placement | CurvilinearTerms | undefined;
    if (placement === undefined) {
      user = undefined;
    } else if (isTerms(placement)) {
      checkTerms("setPlacement", placement);
      user = placement;
    } else {
      checkPlacement("setPlacement", placement);
      user = placement.kind === "affine" ? undefined : placement;
    }
    if (ownTerms(user).length >= MAX_CURVILINEAR_TERMS) {
      throw new RangeError(
        `setPlacement: a draw drawn curvilinear by its route has room for ${MAX_CURVILINEAR_TERMS - 1} terms of its own, its route's being one of ${MAX_CURVILINEAR_TERMS}.`,
      );
    }
    const before = d.user;
    d.user = user;
    if (d.routeTerm) {
      try {
        this.#compose(handle.index, d);
      } catch (error) {
        d.user = before;
        throw error;
      }
    }
    return true;
  }

  /** Whether the draw is drawn curvilinear by its route. */
  has(handle: DrawHandle): boolean {
    return this.#state(handle) !== undefined;
  }

  /** The placement the draw was given (`World.drawPlacement`), apart from its route's term. */
  userPlacement(handle: DrawHandle): Placement | undefined {
    const user = this.#state(handle)?.user;
    return user !== undefined && !isTerms(user) ? user : undefined;
  }

  /** `World.setVisible` for a draw held hidden by its fit: remembered, applied when it is fitted. True when it took it. */
  setVisible(handle: DrawHandle, visible: boolean): boolean {
    const d = this.#state(handle);
    if (!d) {
      return false;
    }
    d.userHidden = !visible;
    if (!d.held) {
      this.#setHidden(handle.index, d.userHidden);
    }
    return true;
  }

  /**
   * The frame's step, after the camera layer placed the anchors: each view's
   * `routes` (by anchor slot, `View.anchorRoutes`) are the anchors placed
   * across a curvilinear map for that view, to its render root. An anchor is curvilinear by
   * the route of the first view that places it across one, and the other
   * views' routes to their own roots are drawn by the same program, with
   * uniforms of their own (a root, a parameter set per view:
   * routes.ts); a view whose route differs in structure is said once. Draws
   * under them are found and held; new, stale or moved ones are requested;
   * fits run for up to `budgetMs`, and what they make is drawn. Returns
   * whether fits are still pending (the loop stays awake).
   */
  frame(
    views: readonly CurvilinearView[],
    budgetMs: number,
    report: (message: string) => void,
  ): boolean {
    this.#report = report;
    this.#sync(views);
    if (this.#anchors.size === 0 && this.#draws.size === 0) {
      return false;
    }
    this.variants.frame();
    for (const [key, anchor] of this.#anchors) {
      anchor.routed = this.routes.sync(
        key,
        anchor.views.flatMap((view) => {
          const camera = view.routes[anchor.source];
          return camera ? [{ id: view.id, camera }] : [];
        }),
        report,
      );
    }
    this.#track();
    for (const [index, d] of this.#draws) {
      const anchor = this.#anchors.get(d.slot);
      if (anchor && d.requested !== this.#stampOf(d, anchor)) {
        this.#request(index, d, anchor, report);
      }
    }
    if (this.cache.pending > 0) {
      this.cache.run(budgetMs);
    }
    for (const index of [...this.#waiting]) {
      const d = this.#draws.get(index);
      const anchor = d && this.#anchors.get(d.slot);
      if (!d || !anchor) {
        this.#waiting.delete(index);
        continue;
      }
      const lattice = this.cache.current(
        d.key,
        String(anchor.shape),
        d.requested,
      );
      if (lattice) {
        this.#waiting.delete(index);
        this.#adopt(index, d, anchor, lattice, d.requested, report);
      }
    }
    const routing = this.#stepRouted(budgetMs, report);
    return this.#runInstances(budgetMs) || this.cache.pending > 0 || routing;
  }

  /**
   * Compiled routes' step: draws requested are written within `budgetMs`
   * (routes.ts), and one whose block is written and whose route's pipelines
   * are made is drawn (it was held hidden until now, as for a fit). A route
   * whose pipelines failed is refused: its draws are fitted. True while any
   * wait.
   */
  #stepRouted(budgetMs: number, report: (message: string) => void): boolean {
    this.routes.run(budgetMs);
    let busy = this.routes.pending;
    for (const index of [...this.#routedWaiting]) {
      const d = this.#draws.get(index);
      const anchor = d && this.#anchors.get(d.slot);
      const routed = anchor?.routed;
      if (!d || !anchor || !routed) {
        this.#routedWaiting.delete(index);
        continue;
      }
      if (!this.routes.placed(index)) {
        busy = true;
        continue;
      }
      const state = this.routes.pipelines(routed);
      if (state === "failed") {
        this.routes.fail(routed, report);
        anchor.routed = undefined;
        this.#routedWaiting.clear();
        return true;
      }
      if (state === "pending") {
        busy = true;
        continue;
      }
      this.#routedWaiting.delete(index);
      d.routed = true;
      d.applied = undefined;
      d.exact = false;
      d.routeTerm = undefined;
      d.appliedStamp = d.requested;
      this.fitVersion++;
      this.#show(index, d);
    }
    return busy;
  }

  /** The world is gone: nothing is kept. */
  clear(): void {
    this.variants.clear();
    this.curvilinearClips.clear();
    this.routes.clear();
    this.cache.clear();
    this.#anchors.clear();
    this.#tileCurvilinearMaps.clear();
    this.#draws.clear();
    this.#waiting.clear();
    this.#routedWaiting.clear();
    this.#errors.clear();
    this.#choices.clear();
    this.#heightNormals.clear();
    this.#gpuInstanced.clear();
    this.#released.clear();
    this.#names.clear();
  }

  // ------------------------------------------------------------------ steps

  /** The stamp a draw's fit is requested at: its anchor's, or for an anchored draw the one that also follows scales. A draw its anchor's compiled route serves has the route's, which a slider or a parameter changing does not move. */
  #stampOf(d: DrawCurvilinearMap, anchor: AnchorCurvilinearMap): number {
    if (this.#routable(d, anchor)) {
      return ROUTED_STAMP + anchor.routed!.id;
    }
    return effectiveAt(d.kind, d.choice) === "anchor"
      ? anchor.pointStamp
      : anchor.stamp;
  }

  /**
   * Whether the anchor's compiled route draws the draw: a mesh placed per
   * vertex, with no terms of its own, that no exact term serves (terrain's
   * `h·n̂`), and not a patch draw (its dice kernel reads the lattices), a point
   * set or a billboard. With `assume`, as if the route were compiled: a draw
   * that would be routed once Cesium IR has loaded waits for it (held, not fitted
   * and then routed); one that is never routed (an exact term, a fit) goes on.
   */
  #routable(
    d: DrawCurvilinearMap,
    anchor: AnchorCurvilinearMap,
    assume = false,
  ): boolean {
    if (
      !(anchor.routed || assume) ||
      d.kind !== "mesh" ||
      effectiveAt(d.kind, d.choice) !== "vertex" ||
      ownTerms(d.user).length > 0
    ) {
      return false;
    }
    const flags =
      this.world.draws.recordsU32[d.index * RECORD_WORDS + FLAGS_WORD]!;
    if (flags & (RecordFlags.patches | RecordFlags.points)) {
      return false;
    }
    const held = this.#heightNormals.get(d.index);
    // A tile made for the other kind of term (`h·n̂`, or `(n̂, h)` under a
    // profile) has no exact term here: the compiled route draws it.
    return !(
      held &&
      held.generation === d.generation &&
      anchor.height &&
      (held.info.profile === true) === (anchor.height.profile !== undefined) &&
      !this.#overridden(anchor)
    );
  }

  /**
   * Whether a view sets the anchor's slider for itself (`View.setParameter`):
   * terrain's exact height term has one weight a world's parameter writes for
   * every view, so while a view overrides it the compiled route draws the
   * terrain (its uniforms are per view).
   */
  #overridden(anchor: AnchorCurvilinearMap): boolean {
    return (
      anchor.linear !== undefined &&
      (this.world.scene.overridden.get(anchor.linear) ?? 0) > 0
    );
  }

  /** The draw's choice (`setCurvilinearAt`) if it is still the draw's. */
  #choiceOf(
    index: number,
    generation: number,
  ): { at: CurvilinearAt; origin: TransformHandle | undefined } {
    const c = this.#choices.get(index);
    return c && c.generation === generation
      ? c
      : { at: "vertex", origin: undefined };
  }

  /** The draw's kind changed what it is fitted as: its cache entry is for the old kind. */
  #rekey(index: number, d: DrawCurvilinearMap): void {
    this.cache.forget(d.key);
    this.#waiting.delete(index);
    d.key = `${index}:${d.generation}:${effectiveAt(d.kind, d.choice)}`;
    d.requested = -1;
  }

  /** Brings the curvilinear anchors up to date with the views' `routes`. */
  #sync(views: readonly CurvilinearView[]) {
    let longest = 0;
    let any = false;
    for (const view of views) {
      longest = Math.max(longest, view.routes.length);
      any ||= view.routes.some(isRoute);
    }
    if (this.#anchors.size === 0 && !any) {
      return; // nothing is curvilinear: the common frame costs this
    }
    const fresh: number[] = [];
    const live = new Set<number>();
    const seen = new Set<number>();
    for (let slot = 0; slot < longest; slot++) {
      const parts = partitionViews(slot, views);
      if (!parts) {
        continue;
      }
      seen.add(slot);
      // The anchors this slot is curvilinear as: one, or when its views reach it
      // by routes of different shape, one per shape that crosses a curvilinear edge
      // (the first the slot's own; the others are virtual, variants.ts).
      const groups = this.variants.sync(slot, parts);
      const keyed: Array<{
        key: number;
        views: readonly CurvilinearView[];
      }> = groups
        ? groups.flatMap((g) =>
            g.slot === IDENTITY_SLOT ? [] : [{ key: g.slot, views: g.views }],
          )
        : [{ key: slot, views: parts[0]!.views }];
      for (const { key, views: group } of keyed) {
        live.add(key);
        const route = group[0]!.routes[slot]!;
        const held = this.#anchors.get(key);
        let now = held;
        if (!held) {
          now = this.#anchorCurvilinearMap(route, slot, group);
          this.#anchors.set(key, now);
          fresh.push(key);
        } else {
          held.views = group;
          if (held.route !== route) {
            const signature = signatureOf(route);
            if (same(signature, held.signature)) {
              // The same curvilinear maps, with the same affine steps before the last, at
              // the same revisions, placed again (as another root's route
              // is): what follows the last curvilinear map is not in a fit (it cancels),
              // so the fits stay and nothing is redone; `affine` stays the
              // one they were made with.
              held.route = route;
            } else {
              now = this.#anchorCurvilinearMap(route, slot, group, signature);
              this.#anchors.set(key, now);
            }
          }
        }
        if (now!.scales.length > 0) {
          this.#followScales(now!);
        }
      }
    }
    this.variants.prune(seen);
    for (const key of [...this.#anchors.keys()]) {
      if (!live.has(key)) {
        this.#anchors.delete(key);
        this.#releaseSlot(key);
      }
    }
    if (fresh.length > 0) {
      this.#scan(new Set(fresh));
    }
  }

  /** A route's curvilinear map state: its fit route, and whether one unit fit serves every scale. */
  #anchorCurvilinearMap(
    route: Route,
    source: number,
    views: readonly CurvilinearView[],
    signature = signatureOf(route),
  ): AnchorCurvilinearMap {
    const linear = this.#linearScale(route);
    const scaled = route.steps.flatMap((s) =>
      s.kind === "curvilinear" && s.curvilinearMap.scale
        ? [curvilinearScaleOf(s.curvilinearMap)]
        : [],
    );
    const shape = this.#name(`s${shapeOf(signature)}`);
    const anchor: AnchorCurvilinearMap = {
      route,
      source,
      views,
      stamp: 0,
      shape,
      signature,
      affine: affinePart(route),
      linear,
      fitRoute: linear ? withoutScales(route) : withFrozenScales(route),
      scales: scaled,
      pointStamp: 0,
      pointRoute: withFrozenScales(route),
      height: heightScaleOf(route),
      routed: undefined,
    };
    this.#restamp(anchor, true);
    return anchor;
  }

  /** Names `key`, the same each time while it is remembered. */
  #name(key: string): number {
    let name = this.#names.get(key);
    if (name === undefined) {
      if (this.#names.size >= MAX_NAMES) {
        this.#names.clear();
      }
      name = ++this.#clock;
      this.#names.set(key, name);
    }
    return name;
  }

  /**
   * Names the anchor's fits' version and its anchored draws': the shape, the
   * curvilinear maps' revisions and the scales a fit (or a placing) follows. A state the
   * anchor was in before has its name again, so what was fitted for it is
   * current.
   */
  #restamp(anchor: AnchorCurvilinearMap, fits: boolean): void {
    const base = `${anchor.shape}:${anchor.signature.revisions.join(",")}`;
    const scales = anchor.scales.join(",");
    if (fits) {
      anchor.stamp = this.#name(
        anchor.linear ? `f${base}` : `f${base}:${scales}`,
      );
    }
    anchor.pointStamp = this.#name(`p${base}:${scales}`);
  }

  /**
   * The parameter of the route's only scaled curvilinear map, when the displacement is
   * exactly linear in it: that curvilinear map goes forward and only affine steps follow
   * (the affine part treats curvilinear maps as identity, so `D = s · D₁`), and the
   * parameter is the world's, so the GPU reads it as a weight.
   */
  #linearScale(route: Route): CurvilinearScale | undefined {
    let at = -1;
    for (let i = 0; i < route.steps.length; i++) {
      const s = route.steps[i]!;
      if (s.kind === "curvilinear" && s.curvilinearMap.scale) {
        if (at >= 0) {
          return undefined;
        }
        at = i;
      }
    }
    if (at < 0) {
      return undefined;
    }
    const step = route.steps[at]!;
    if (step.kind !== "curvilinear" || step.inverse) {
      return undefined;
    }
    for (let i = at + 1; i < route.steps.length; i++) {
      if (route.steps[i]!.kind !== "affine") {
        return undefined;
      }
    }
    // The first view's route may read its own value (`View.setParameter`):
    // the weight is the world's parameter behind it, so every view's draws
    // share it and a view's override is seen (`#overridden`).
    const scale = sourceScale(step.curvilinearMap.scale!);
    return this.world.scene.parameters.has(scale) ? scale : undefined;
  }

  /**
   * A scale changed: anchored draws are evaluated again (their rotation is
   * not linear in it), and where it is not a weight (`linear`) the fits are
   * redone too, as for a revision.
   */
  #followScales(anchor: AnchorCurvilinearMap): void {
    let k = 0;
    let changed = false;
    for (const s of anchor.route.steps) {
      if (s.kind === "curvilinear" && s.curvilinearMap.scale) {
        const v = curvilinearScaleOf(s.curvilinearMap);
        changed ||= v !== anchor.scales[k];
        anchor.scales[k++] = v;
      }
    }
    if (changed) {
      anchor.pointRoute = withFrozenScales(anchor.route);
      if (!anchor.linear) {
        anchor.fitRoute = withFrozenScales(anchor.route);
      }
      this.#restamp(anchor, !anchor.linear);
    }
  }

  /** Draws under the slots, not yet drawn curvilinear, are found. */
  #scan(slots: ReadonlySet<number>): void {
    for (let index = 0; index < this.world.draws.drawCount; index++) {
      if (
        this.world.draws.drawBatches[index] === undefined ||
        this.#draws.has(index)
      ) {
        continue;
      }
      if (slots.has(this.#slotOf(index))) {
        this.#register(index, this.world.draws.drawGeneration[index]!);
      }
    }
  }

  /** The key of the anchor a draw is curvilinear as: its transform's slot, or for a twin of a per-view variant (variants.ts) its group's. */
  #slotOf(index: number): number {
    return (
      this.variants.slotOf(index) ??
      this.world.scene.transformAnchor[
        this.world.draws.recordsU32[index * RECORD_WORDS + TRANSFORM_WORD]!
      ]!
    );
  }

  /** Holds the draw hidden and notes it, when its anchor is curvilinear and it can be. */
  #register(index: number, generation: number): void {
    if (
      this.#draws.has(index) ||
      this.world.draws.drawBatches[index] === undefined
    ) {
      return;
    }
    const o = index * RECORD_WORDS;
    const slot = this.#slotOf(index);
    if (!this.#anchors.has(slot)) {
      return;
    }
    const flags = this.world.draws.recordsU32[o + FLAGS_WORD]!;
    const count = this.world.draws.recordsU32[o + INSTANCE_COUNT_WORD]!;
    // A point set's cull reads positions a placement doesn't reach, and a
    // pool's instances are written by the GPU: a `PointSource` carries its
    // points through the route in the pass that writes them (its carrier
    // draw, which is a mesh draw to these rules), so neither draw is
    // placed. A point set no source owns is drawn at its anchor's affine
    // place, affine, and the engine says so once.
    if (flags & RecordFlags.points) {
      const mesh = this.world.draws.drawBatches[index]!.mesh;
      if (!this.#sources.has(mesh.id)) {
        this.#say(
          "points",
          "curvilinear map: a point set no PointSource owns is drawn at its anchor's place, affine: its cull reads positions the placement doesn't reach.",
        );
      }
      return;
    }
    if (count > 0 && this.#gpuInstanced.get(index) === generation) {
      return;
    }
    const kind: DrawKind =
      count > 0
        ? "instances"
        : flags & RecordFlags.billboard
          ? "billboard"
          : "mesh";
    const own = this.world.scene.drawPlacements[index];
    const choice = this.#choiceOf(index, generation);
    const d: DrawCurvilinearMap = {
      index,
      generation,
      slot,
      kind,
      key: "",
      choice: choice.at,
      origin: choice.origin,
      held: true,
      userHidden: (flags & RecordFlags.hidden) !== 0,
      user: own ? (own.placement ?? own.terms) : undefined,
      applied: undefined,
      routeTerm: undefined,
      exact: false,
      routed: false,
      instances:
        kind === "instances"
          ? {
              base: this.#captureInstances(index, count),
              next: 0,
              stamp: -1,
              matrix: new Float64Array(16),
            }
          : undefined,
      requested: -1,
      askedStamp: undefined,
      appliedStamp: -1,
      matrix: new Float64Array(16),
      originAt: new Float64Array(3),
    };
    d.key = `${index}:${generation}:${effectiveAt(kind, d.choice)}`;
    this.#draws.set(index, d);
    this.#setHidden(index, true);
    this.#checkReleased(index, d);
  }

  /** A draw found again keeps its fits only if it is where and as it was when they were made. */
  #checkReleased(index: number, d: DrawCurvilinearMap): void {
    const kept = this.#released.get(index);
    if (!kept) {
      return;
    }
    this.#released.delete(index);
    const handle = this.#handle(index, d);
    const m = drawMatrix(this.world, handle, this.#scratch);
    let as = kept.generation === d.generation && kept.key === d.key && !!m;
    if (as && differs(m!, kept.matrix)) {
      as = false;
    }
    if (as && effectiveAt(d.kind, d.choice) === "anchor") {
      const at = this.#originOf(index, d);
      as = !!at && at.every((v, i) => v === kept.origin[i]);
    }
    if (as) {
      for (const fit of kept.fits) {
        this.cache.restore(d.key, fit);
      }
    }
  }

  /** An instanced draw's matrices as the application wrote them (the instance table's). */
  #captureInstances(index: number, count: number): Float32Array {
    const first =
      this.world.draws.recordsU32[index * RECORD_WORDS + INSTANCE_FIRST_WORD]!;
    const base = new Float32Array(count * 16);
    const m = new Float64Array(16);
    for (let k = 0; k < count; k++) {
      readInstanceMatrix(this.world.draws.instances.f32, first + k, m);
      base.set(m, k * 16);
    }
    return base;
  }

  /** Reports `message` once, with the frame's report. */
  #say(key: string, message: string): void {
    if (this.#report && !this.#said.has(key)) {
      this.#said.add(key);
      this.#report(message);
    }
  }

  /** The anchor is no longer curvilinear: its draws go back as they were. */
  #releaseSlot(slot: number): void {
    for (const [index, d] of [...this.#draws]) {
      if (d.slot !== slot) {
        continue;
      }
      this.#unroute(index, d);
      this.#draws.delete(index);
      this.#waiting.delete(index);
      // Its fits are kept for if the anchor is curvilinear again (a re-root back),
      // out of the cache, which holds nothing for an affine draw.
      const fits = this.cache.take(d.key);
      if (fits.length > 0 && d.requested >= 0 && !d.instances) {
        this.#released.set(index, {
          generation: d.generation,
          key: d.key,
          matrix: d.matrix.slice(),
          origin: d.originAt.slice(),
          fits,
        });
      }
      const handle = this.#handle(index, d);
      if (this.world.hasDraw(handle)) {
        if (d.instances) {
          this.#restoreInstances(index, d);
        } else {
          setPlacement(this.world, handle, d.user);
        }
        this.#setHidden(index, d.userHidden);
      }
    }
    this.routes.release(slot);
  }

  /** Draws whose transforms moved are fitted again (their matrix to the anchor is in the fit). */
  #track(): void {
    const revision = this.world.scene.transformRevision_;
    if (revision === this.#transformRevision) {
      return;
    }
    this.#transformRevision = revision;
    for (const [index, d] of this.#draws) {
      if (d.requested < 0) {
        continue;
      }
      const m = drawMatrix(this.world, this.#handle(index, d), this.#scratch);
      if (m && differs(m, d.matrix)) {
        this.#outdated(d);
        continue;
      }
      // An anchored draw moves about another transform's origin.
      if (d.origin && !d.instances) {
        const at = this.#originOf(index, d);
        if (
          at &&
          (at[0] !== d.originAt[0] ||
            at[1] !== d.originAt[1] ||
            at[2] !== d.originAt[2])
        ) {
          this.#outdated(d);
        }
      }
    }
  }

  /**
   * The draw's term was made for a matrix or an origin it no longer has: it is
   * asked for again, and the fit held for the route's stamp is dropped, which
   * the cache would otherwise hand back as current (the stamp is the same).
   */
  #outdated(d: DrawCurvilinearMap): void {
    d.requested = -1;
    this.cache.forget(d.key);
  }

  /** The origin an anchored draw moves about, in its anchor's coordinates (float64): its origin transform's, or its own. */
  #originOf(index: number, d: DrawCurvilinearMap): Float64Array | undefined {
    const m = d.origin
      ? this.world.transformAlive(d.origin)
        ? this.world.worldMatrix(d.origin, new Float64Array(16))
        : undefined
      : drawMatrix(this.world, this.#handle(index, d), new Float64Array(16));
    return m ? Float64Array.of(m[12]!, m[13]!, m[14]!) : undefined;
  }

  /** The draw leaves a compiled route (it is fitted, or drawn by its exact term): its block and variant go. */
  #unroute(index: number, d: DrawCurvilinearMap): void {
    if (d.routed || this.routes.has(index)) {
      this.routes.unroute(index);
      this.#routedWaiting.delete(index);
      d.routed = false;
    }
  }

  /**
   * Asks for the draw's term at the anchor's stamp: terrain's exact height
   * term, which needs no fit; the compiled route's draw (no fit: its data is
   * written within the frame's budget); an anchored draw's lattice or a
   * vertex fit, both through the cache, drawn at once if it is ready (or a
   * stale one is); or an instanced draw's pass.
   */
  #request(
    index: number,
    d: DrawCurvilinearMap,
    anchor: AnchorCurvilinearMap,
    report: (message: string) => void,
  ): void {
    const handle = this.#handle(index, d);
    const at = effectiveAt(d.kind, d.choice);
    const stamp = this.#stampOf(d, anchor);
    const matrix = drawMatrix(this.world, handle, new Float64Array(16))!;
    d.matrix.set(matrix);
    const asked = d.requested;
    d.requested = stamp;
    if (d.instances) {
      this.#countAsk(d, stamp, true);
      d.instances.next = 0;
      d.instances.stamp = stamp;
      d.instances.matrix.set(matrix);
      this.#instancePasses.add(index);
      return;
    }
    const record = this.world.draws;
    const o = index * RECORD_WORDS;
    const own = this.world.scene.drawPlacements[index];
    // A routed draw's record holds its drawn sphere: its own is the route's.
    const routedBase = this.routes.base(index);
    const center = routedBase
      ? [...routedBase.center]
      : own
        ? [...own.center]
        : [0, 1, 2].map((i) => record.recordsF32[o + CENTER_WORD + i]!);
    const radius =
      routedBase?.radius ?? own?.base ?? record.recordsF32[o + RADIUS_WORD]!;
    const exact =
      at === "vertex" ? this.#exactTerm(index, d, anchor, matrix) : undefined;
    if (exact) {
      this.#unroute(index, d);
      this.cache.forget(d.key);
      this.#waiting.delete(index);
      this.#adoptTerm(index, d, exact, undefined, stamp, report);
      return;
    }
    if (
      !anchor.routed &&
      this.routes.awaitingIr(d.slot) &&
      this.#routable(d, anchor, true)
    ) {
      // The route that will draw it waits for Cesium IR: no fit meanwhile, the draw stays held, and it is asked for again next tick.
      d.requested = asked;
      return;
    }
    if (anchor.routed && this.#routable(d, anchor)) {
      // The compiled route draws it: no fit. Held until its block is written and its pipelines are made.
      this.cache.forget(d.key);
      this.#waiting.delete(index);
      this.routes.request(
        index,
        d.generation,
        anchor.routed,
        matrix,
        center,
        radius,
      );
      this.#routedWaiting.add(index);
      return;
    }
    this.#unroute(index, d);
    const geometricError = this.#errors.get(index) ?? 0;
    const tolerance = Math.max(
      TOLERANCE_FLOOR,
      geometricError * GEOMETRIC_ERROR_SHARE,
    );
    const operation = describeRoute(anchor.route);
    const { fitRoute, affine, pointRoute } = anchor;
    let produce: FitJob;
    if (at === "anchor") {
      const origin =
        this.#originOf(index, d) ??
        Float64Array.of(matrix[12]!, matrix[13]!, matrix[14]!);
      d.originAt.set(origin);
      produce = () =>
        anchorFit(
          pointRoute,
          affine,
          matrix,
          origin,
          center,
          radius,
          operation,
          report,
        );
    } else {
      produce = () =>
        fitDraw(
          fitRoute,
          affine,
          matrix,
          center,
          radius,
          tolerance,
          operation,
          report,
        );
    }
    const stats = this.#counts;
    const run = produce;
    produce = () => {
      if (at === "anchor") {
        stats.placed++;
      } else {
        stats.fitsRun++;
      }
      return run();
    };
    this.#countAsk(d, stamp, at === "anchor");
    const stale = this.cache.request(
      d.key,
      String(anchor.shape),
      stamp,
      produce,
    );
    const current = this.cache.current(d.key, String(anchor.shape), stamp);
    if (current) {
      this.#waiting.delete(index);
      this.#adopt(index, d, anchor, current, stamp, report);
      return;
    }
    this.#waiting.add(index);
    if (stale && stale !== d.applied) {
      this.#adopt(index, d, anchor, stale, -1, report);
    }
  }

  /**
   * Terrain's exact term: the draw's `h·n̂` attribute times the factor's
   * weight, when the route is a height-scale curvilinear map on the ellipsoid the
   * attribute was made on and the draw's model is a translation (so the
   * attribute's meters are the model's). Under a profile (a ceiling) the
   * attribute is `(n̂, h)` and the term is G(h)·n̂ (shaders/heightProfile.slang),
   * with the base, ceiling and band in the term, the factor still the weight.
   * Undefined otherwise: the draw is fitted like any.
   */
  #exactTerm(
    index: number,
    d: DrawCurvilinearMap,
    anchor: AnchorCurvilinearMap,
    matrix: Float64Array,
  ): WeightedTerm | undefined {
    const height = anchor.height;
    const held = this.#heightNormals.get(index);
    if (
      !height ||
      !held ||
      held.generation !== d.generation ||
      (anchor.routed && this.#overridden(anchor))
    ) {
      return undefined;
    }
    const { radii, maxDistance } = held.info;
    const profile = height.profile;
    const base = height.baseHeight ?? 0;
    // A profile carries its base in the term; a plain scale is exact about 0.
    if (
      !sameRadii(radii, height.radii) ||
      (profile === undefined && base !== 0) ||
      (held.info.profile === true) !== (profile !== undefined) ||
      !isTranslation(matrix)
    ) {
      return undefined;
    }
    const mesh = this.world.draws.drawBatches[index]!.mesh;
    const components = this.world.scene.meshRanges
      .get(mesh.id)
      ?.named?.get(
        profile ? HEIGHT_PROFILE_ATTRIBUTE : HEIGHT_NORMAL_ATTRIBUTE,
      );
    if (components === undefined || components < (profile ? 4 : 3)) {
      return undefined;
    }
    // (factor − 1) times the scale in force: a world's parameter is read by
    // the GPU as a weight; any other scale is a constant, redone when it
    // changes.
    const k = height.factor - 1;
    let weight: TermWeight;
    if (anchor.linear) {
      weight = {
        scale: k,
        factors: [{ parameter: anchor.linear, offset: 0, slope: 1 }],
      };
    } else {
      const s = anchor.scales.length > 0 ? anchor.scales[0]! : 1;
      weight = constantWeight(k * s);
    }
    return {
      term: profile
        ? {
            kind: "attribute",
            semantic: HEIGHT_PROFILE_ATTRIBUTE,
            absolute: false,
            // |G(h)| ≤ |h| + |base|: G is h − base below the blend and
            // nowhere farther from 0 than that.
            maxDistance: maxDistance + Math.abs(base),
            profile: { base, ceiling: profile.ceiling, band: profile.band },
          }
        : {
            kind: "attribute",
            semantic: HEIGHT_NORMAL_ATTRIBUTE,
            absolute: false,
            maxDistance,
          },
      weight,
    };
  }

  /** Draws `lattice` as the draw's route term, and shows the draw if it was held. */
  #adopt(
    index: number,
    d: DrawCurvilinearMap,
    anchor: AnchorCurvilinearMap,
    lattice: CubicLattice,
    stamp: number,
    report: (message: string) => void,
  ): void {
    if (lattice !== d.applied) {
      const weight: TermWeight =
        anchor.linear && effectiveAt(d.kind, d.choice) === "vertex"
          ? {
              scale: 1,
              factors: [{ parameter: anchor.linear, offset: 0, slope: 1 }],
            }
          : constantWeight(1);
      this.#adoptTerm(
        index,
        d,
        { term: lattice, weight },
        lattice,
        stamp,
        report,
      );
      return;
    }
    d.appliedStamp = stamp;
    this.#show(index, d);
  }

  /** Draws `term` as the draw's route term. */
  #adoptTerm(
    index: number,
    d: DrawCurvilinearMap,
    term: WeightedTerm,
    lattice: CubicLattice | undefined,
    stamp: number,
    report: (message: string) => void,
  ): void {
    d.applied = lattice;
    d.exact = lattice === undefined;
    d.routeTerm = term;
    this.fitVersion++;
    try {
      this.#compose(index, d);
    } catch (error) {
      report(
        `curvilinear map: a draw's fit could not be drawn: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    d.appliedStamp = stamp;
    this.#show(index, d);
  }

  /** Shows the draw if its first term has landed. */
  #show(index: number, d: DrawCurvilinearMap): void {
    if (d.held) {
      d.held = false;
      this.#setHidden(index, d.userHidden);
    }
  }

  /** Sets the draw's terms: its own, then its route's. A billboard takes its route's lattice alone, at its anchor. */
  #compose(index: number, d: DrawCurvilinearMap): void {
    const own = d.kind === "billboard" ? [] : ownTerms(d.user);
    const terms: CurvilinearTerms = [...own, d.routeTerm!];
    setPlacement(this.world, this.#handle(index, d), terms, {
      anchored: d.kind === "billboard",
    });
  }

  /**
   * Moves the instances of draws with a pass under way, within `budgetMs`
   * (one chunk of one draw at least, so a pass always goes on); true while
   * any remain. A pass that has moved every instance shows its draw.
   */
  #runInstances(budgetMs: number): boolean {
    if (this.#instancePasses.size === 0) {
      return false;
    }
    const deadline = performance.now() + budgetMs;
    let first = true;
    for (const index of [...this.#instancePasses]) {
      const d = this.#draws.get(index);
      const anchor = d && this.#anchors.get(d.slot);
      const state = d?.instances;
      if (!d || !anchor || !state) {
        this.#instancePasses.delete(index);
        continue;
      }
      const count = state.base.length / 16;
      while (state.next < count && (first || performance.now() < deadline)) {
        const to = Math.min(count, state.next + INSTANCE_CHUNK);
        this.#moveInstances(index, d, anchor, state.next, to);
        state.next = to;
        first = false;
      }
      if (state.next >= count) {
        this.#instancePasses.delete(index);
        d.appliedStamp = state.stamp;
        this.fitVersion++;
        this.#show(index, d);
      }
    }
    return this.#instancePasses.size > 0;
  }

  /**
   * Instances `from` to `to` of the draw drawn at the route's image of their
   * origins (`correctedInstance`): their own matrices, the application's,
   * are in `base`, and the instance table gets the moved ones.
   */
  #moveInstances(
    index: number,
    d: DrawCurvilinearMap,
    anchor: AnchorCurvilinearMap,
    from: number,
    to: number,
  ): void {
    const state = d.instances!;
    const { f32, u32 } = this.world.draws.instances;
    const first =
      this.world.draws.recordsU32[index * RECORD_WORDS + INSTANCE_FIRST_WORD]!;
    const wd = state.matrix;
    const l = linearPart(wd);
    const lInverse = invert3(l);
    if (!lInverse) {
      return;
    }
    const corrector = anchorCorrector(anchor.pointRoute, anchor.affine);
    const base = new Float64Array(16);
    const out = new Float64Array(16);
    const f = new Float64Array(3);
    for (let k = from; k < to; k++) {
      for (let j = 0; j < 16; j++) {
        base[j] = state.base[k * 16 + j]!;
      }
      // The instance's origin in the anchor's coordinates: the draw's matrix times its own.
      f[0] =
        wd[0]! * base[12]! + wd[4]! * base[13]! + wd[8]! * base[14]! + wd[12]!;
      f[1] =
        wd[1]! * base[12]! + wd[5]! * base[13]! + wd[9]! * base[14]! + wd[13]!;
      f[2] =
        wd[2]! * base[12]! + wd[6]! * base[13]! + wd[10]! * base[14]! + wd[14]!;
      const correction = corrector(f);
      const m = correction
        ? correctedInstance(base, l, lInverse, correction, out)
        : base;
      const slot = first + k;
      const w = slot * INSTANCE_WORDS;
      writeInstance(
        f32,
        u32,
        slot,
        m,
        0,
        u32[w + 12]!,
        u32[w + 13]!,
        u32[w + 14]!,
        u32[w + 15]!,
      );
      this.world.draws.instances.mark(slot);
    }
    this.world.version++;
    this.world.changedViews |=
      this.world.draws.recordsU32[index * RECORD_WORDS + VIEW_MASK_WORD]!;
  }

  /** An instanced draw's instances go back to the application's matrices. */
  #restoreInstances(index: number, d: DrawCurvilinearMap): void {
    const state = d.instances!;
    const { f32, u32 } = this.world.draws.instances;
    const first =
      this.world.draws.recordsU32[index * RECORD_WORDS + INSTANCE_FIRST_WORD]!;
    const count = state.base.length / 16;
    const m = new Float64Array(16);
    for (let k = 0; k < count; k++) {
      m.set(state.base.subarray(k * 16, k * 16 + 16));
      const slot = first + k;
      const w = slot * INSTANCE_WORDS;
      writeInstance(
        f32,
        u32,
        slot,
        m,
        0,
        u32[w + 12]!,
        u32[w + 13]!,
        u32[w + 14]!,
        u32[w + 15]!,
      );
      this.world.draws.instances.mark(slot);
    }
    this.#instancePasses.delete(index);
    this.world.version++;
    this.world.changedViews |=
      this.world.draws.recordsU32[index * RECORD_WORDS + VIEW_MASK_WORD]!;
  }

  #setHidden(index: number, hidden: boolean): void {
    const o = index * RECORD_WORDS + FLAGS_WORD;
    const flags = this.world.draws.recordsU32[o]!;
    const next = hidden
      ? flags | RecordFlags.hidden
      : flags & ~RecordFlags.hidden;
    if (next !== flags) {
      this.world.draws.drawConstants.setFlags(index, next);
      this.world.markDirty(index);
    }
  }

  #handle(index: number, d: DrawCurvilinearMap): DrawHandle {
    return { index, generation: d.generation, name: undefined };
  }

  #state(handle: DrawHandle): DrawCurvilinearMap | undefined {
    const d = this.#draws.get(handle.index);
    return d && d.generation === handle.generation ? d : undefined;
  }
}

const isRoute = (route: Route | undefined): boolean => route !== undefined;

/** `CurvilinearTerms` as opposed to a public `Placement`. */
function isTerms(
  placement: Placement | CurvilinearTerms,
): placement is CurvilinearTerms {
  return Array.isArray(placement);
}

/** The terms a draw's own placement makes (none for none, or an identity). */
function ownTerms(
  user: Placement | CurvilinearTerms | undefined,
): CurvilinearTerms {
  if (user === undefined) {
    return [];
  }
  return isTerms(user) ? user : (termsOf(user) ?? []);
}

/** What a fit depends on in a route: its curvilinear maps (at their revisions) and the affine steps before the last of them. */
function signatureOf(route: Route): AnchorCurvilinearMap["signature"] {
  let last = -1;
  route.steps.forEach((s, i) => {
    if (s.kind === "curvilinear") {
      last = i;
    }
  });
  const signature: AnchorCurvilinearMap["signature"] = {
    curvilinearMaps: [],
    inverse: [],
    prefix: [],
    revisions: [],
  };
  route.steps.forEach((s, i) => {
    if (s.kind === "curvilinear") {
      signature.curvilinearMaps.push(s.curvilinearMap);
      signature.inverse.push(s.inverse);
      signature.revisions.push(s.curvilinearMap.revision);
    } else if (i < last) {
      signature.prefix.push(...s.matrix);
    }
  });
  return signature;
}

function same(
  a: AnchorCurvilinearMap["signature"],
  b: AnchorCurvilinearMap["signature"],
): boolean {
  return (
    a.curvilinearMaps.length === b.curvilinearMaps.length &&
    a.curvilinearMaps.every(
      (w, i) =>
        w === b.curvilinearMaps[i] &&
        a.inverse[i] === b.inverse[i] &&
        a.revisions[i] === b.revisions[i],
    ) &&
    a.prefix.length === b.prefix.length &&
    a.prefix.every((v, i) => v === b.prefix[i])
  );
}

const curvilinearIds = new WeakMap<CurvilinearMap, number>();
let curvilinearIdCount = 0;

/** The signature without its revisions, as a string: two routes with it have displacements of one kind, refitted when a revision moves. */
function shapeOf(signature: AnchorCurvilinearMap["signature"]): string {
  const curvilinearMaps = signature.curvilinearMaps.map((w, i) => {
    let id = curvilinearIds.get(w);
    if (id === undefined) {
      id = ++curvilinearIdCount;
      curvilinearIds.set(w, id);
    }
    return `${id}${signature.inverse[i] ? "i" : "f"}`;
  });
  return `${curvilinearMaps.join(",")}|${signature.prefix.join(",")}`;
}

function differs(a: Float64Array, b: Float64Array): boolean {
  for (let i = 0; i < 16; i++) {
    if (a[i] !== b[i]) {
      return true;
    }
  }
  return false;
}

/** How a draw is curvilinear: a mesh as it chose, a billboard or instances at their anchors. */
function effectiveAt(kind: DrawKind, choice: CurvilinearAt): CurvilinearAt {
  return kind === "mesh" ? choice : "anchor";
}

/** The route is one forward height-scale curvilinear map, and only affine steps follow it. */
function heightScaleOf(route: Route): HeightScale | undefined {
  const [first, ...rest] = route.steps;
  if (
    !first ||
    first.kind !== "curvilinear" ||
    first.inverse ||
    first.curvilinearMap.heightScale === undefined
  ) {
    return undefined;
  }
  return rest.every((s) => s.kind === "affine")
    ? first.curvilinearMap.heightScale
    : undefined;
}

/** Whether two ellipsoids' radii agree to a millimeter. */
function sameRadii(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): boolean {
  return a.every((r, i) => Math.abs(r - b[i]!) <= 1e-3);
}

/** Whether a column-major 4×4's linear part is the identity (a pure translation). */
function isTranslation(m: Float64Array): boolean {
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const linear = [
    m[0]!,
    m[1]!,
    m[2]!,
    m[4]!,
    m[5]!,
    m[6]!,
    m[8]!,
    m[9]!,
    m[10]!,
  ];
  return linear.every((v, i) => Math.abs(v - identity[i]!) <= 1e-12);
}

/**
 * The lattice of one anchored draw (`anchorLattice`): the route's image of
 * `origin` and its rotation there, as the displacement of the draw's model
 * coordinates over its bounding sphere. Exact, so it is made at once.
 */
function anchorFit(
  route: Route,
  anchorAffine: Float64Array,
  matrix: Float64Array,
  origin: Float64Array,
  center: number[],
  radius: number,
  operation: string,
  report: (message: string) => void,
): CubicLattice {
  const scale = Math.max(radius, 1e-3);
  const correction = anchorCorrector(route, anchorAffine)(origin);
  const lattice = correction
    ? anchorLattice(correction, matrix, origin, { center, scale }, operation)
    : undefined;
  if (lattice) {
    return lattice;
  }
  report(
    `curvilinear map: ${operation} is not finite or not invertible at an anchored draw's origin; the draw is drawn affine`,
  );
  return {
    kind: "cubic",
    center,
    scale,
    cells: 1,
    coefficients: new Float64Array(60),
    errorBound: Number.MAX_VALUE,
    estimate: true,
    operation: `anchor failed: ${operation}`,
  };
}

/** The route's curvilinear maps in words, for a fit's `operation`. */
function describeRoute(route: Route): string {
  const curvilinearMaps = route.steps.flatMap((s) =>
    s.kind === "curvilinear"
      ? [
          `${s.curvilinearMap.description ?? `${s.curvilinearMap.from.name} to ${s.curvilinearMap.to.name}`}${s.inverse ? " (inverse)" : ""}`,
        ]
      : [],
  );
  return `${route.frame.name} to ${route.base.name}: ${curvilinearMaps.join(", then ")}`;
}

/**
 * The fit of one draw: the route's displacement over its bounding sphere in
 * model space, to `tolerance` meters. `matrix` is the draw's model-to-anchor
 * matrix and `anchorAffine` the anchor's place; the lattice's error is
 * returned in meters, as it is measured in the model's units.
 */
function* fitDraw(
  route: Route,
  anchorAffine: Float64Array,
  matrix: Float64Array,
  center: number[],
  radius: number,
  tolerance: number,
  operation: string,
  report: (message: string) => void,
): FitSteps {
  const scale = Math.max(radius, 1e-3);
  try {
    const meters = Math.hypot(matrix[0]!, matrix[1]!, matrix[2]!) || 1;
    const affine = multiply(mat4(), anchorAffine, matrix);
    const fit = yield* fitLatticeSteps(
      routeDisplacement(route, matrix, affine),
      { center, scale },
      { tolerance: tolerance / meters, operation },
    );
    return meters === 1 ? fit : { ...fit, errorBound: fit.errorBound * meters };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report(
      `curvilinear map: the fit of ${operation} failed (${message}); the draw is drawn affine`,
    );
    return {
      kind: "cubic",
      center,
      scale,
      cells: 1,
      coefficients: new Float64Array(60),
      errorBound: Number.MAX_VALUE,
      estimate: true,
      operation: `fit failed: ${message}`,
    };
  }
}
