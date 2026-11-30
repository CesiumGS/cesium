// The transform graph (docs/design/transform-graph.md): a tree of nodes, each placed in
// its parent by an affine matrix, a curvilinear map, or a switch that picks
// one of those per view. Content, cameras and lights sit at nodes; a route
// between two nodes (route.ts) is what composes those maps. No geo knowledge here.

import type { TableValues } from "./evaluate.ts";
import type { RowContinuity } from "./tableWindow.ts";

/** A view's key, for a switch's choices and per-view parameter values: a name, a number, or the engine's own view object. */
export type ViewId = string | number | object;

/** A curvilinear map's parameter values: explicit scalars, never closures. */
export type Params = Readonly<Record<string, number>>;

/**
 * A curvilinear node's function, in float64. `forward` maps a point of the node
 * to its parent, writing the result to `out` and, when `jacobian` is given
 * and the function knows its derivative, the 3×3 Jacobian to it
 * (column-major). A function that leaves `jacobian` untouched gets central
 * differences. It must be a pure function of `p` and `params`, with no
 * free variables but `Math`: the IR parser reads its source.
 */
export type CurvilinearForward = (
  p: ArrayLike<number>,
  params: Params,
  out: Float64Array,
  jacobian?: Float64Array,
) => void;

/** The inverse of a curvilinear map: a point of the parent back to the node. */
export type CurvilinearInverse = (
  q: ArrayLike<number>,
  params: Params,
  out: Float64Array,
) => void;

/**
 * A parallelepiped of a node's input coordinates: `center` ± the columns of
 * `axes` (column-major 3×3, the half axes), every point `center + axes · t`
 * with t in [-1, 1]³. Where the coordinates are geographic, `center` is
 * (longitude, latitude, height) as ever and `axes` is in local meters at the
 * center: its rows are east, north and up, an east meter being
 * 1 / (RAD · (N + h) cos φ) degrees of longitude and a north meter
 * 1 / (RAD · (M + h)) degrees of latitude, with N and M the radii of
 * curvature. The box a bound gives is in the output's coordinates likewise.
 */
export interface BoundRegion {
  readonly center: ArrayLike<number>;
  readonly axes: ArrayLike<number>;
}

/**
 * A bound on a Jacobian over a region (the mean value theorem's): with
 * `basisIn` and `basisOut` orthonormal (column-major 3×3, their columns the
 * axes the bound is stated along), J = R_out · J' · R_inᵀ, where
 * |J'_ij| ≤ `absJ`_ij (column-major) at every point of the region for every
 * parameter value in range. A displacement x - c across the region then moves
 * the output along R_out's axis i by at most Σ_j absJ_ij |(R_inᵀ(x - c))_j|.
 */
export interface DeclaredBound {
  readonly basisIn: ArrayLike<number>;
  readonly basisOut: ArrayLike<number>;
  readonly absJ: ArrayLike<number>;
}

export interface CurvilinearSpec {
  forward: CurvilinearForward;
  /** Left out, the route solves by Newton with the Jacobian. */
  inverse?: CurvilinearInverse;
  /** The parameters' names and their starting values. */
  params: Params;
  /** What the function is, in a route's `shapeKey`; the node's name when left out. */
  id?: string;
  /**
   * 1σ in meters, for accuracy propagation (`accuracyAlong`). Absent means
   * unstated ("can't tell"): a route through the node has an unbounded
   * accuracy. A node that is exact by definition says so with 0.
   */
  accuracy?: number;
  /**
   * The function as restricted-JS text, for the compiler's IR (`parseTransform`),
   * where `forward` is not itself parseable (a built-in with a closed-form Jacobian).
   */
  source?: string;
  /** The parameters the output is affine in (displacement ∝ parameter): uniforms in a GPU residual, with no per-frame work. */
  separable?: readonly string[];
  /**
   * @internal Constant tables the source reads as `params.<table>.<column>`
   * (CS-56): each table's columns by name, one row count per table, the
   * column a search reads sorted ascending. The data isn't part of the
   * compiled program: two specs whose sources match and whose tables differ
   * share one shader and pipeline. A route unrolls at most 1,024 rows of a
   * table it reads by constant rows or with no window.
   */
  tables?: TableValues;
  /**
   * @internal A check that the function is continuous where the tables' rows
   * join (CS-56): with it, and a join gap within its tolerance, a search
   * counts as a kink in the bounds; without it, as a step (`ir/kinks.ts`).
   */
  continuousRows?: RowContinuity;
  /**
   * The values of separable parameters at which the function is the
   * identity (an exaggeration's factor 1, an offset's 0). A curvilinear map's strength
   * `s` (a slider) draws the function at `identity + s · (value − identity)`
   * for each, which is `p + s · (f(p) − p)`; a spec without them can't be
   * scaled that way.
   */
  identity?: Params;
  /**
   * A closed-form bound on the Jacobian over a parallelepiped of the input
   * coordinates (`BoundRegion`), for every value of the parameters in
   * `ranges`. Absent for a function without one: a route through it is
   * sampled.
   */
  bound?: (
    region: BoundRegion,
    ranges: Readonly<Record<string, readonly [number, number]>>,
  ) => DeclaredBound;
  /**
   * Which sides of the function are geographic coordinates (longitude and
   * latitude in degrees, height in meters). A region there is in local
   * meters: see `BoundRegion`.
   */
  geographic?: { readonly in?: boolean; readonly out?: boolean };
}

/** An edge placed by a constant matrix, or by one that depends on time. */
export interface AffineEdge {
  readonly kind: "affine";
  /** Child to parent, column-major float64; the node's own copy. */
  readonly matrix: Float64Array | undefined;
  readonly at: ((seconds: number, out: Float64Array) => void) | undefined;
  /**
   * 1σ in meters the edge states for its placement, for `accuracyAlong`.
   * Exactness is declared, never inferred from the matrix (decision
   * CS-1322): absent, the placement is unstated, and a route through it is
   * unbounded unless `accuracyAlong`'s `affine` option answers for it. An
   * edge that is exact by definition (an identity, a copy of a route already
   * resolved) says 0.
   */
  readonly accuracy?: number;
}

export interface CurvilinearEdge {
  readonly kind: "curvilinear";
  readonly spec: CurvilinearSpec;
}

/** What a switch may choose between: not another switch. */
export type PlainEdge = AffineEdge | CurvilinearEdge;

/** A transform chosen per view, like a variant set: every view still sees a tree. */
export interface SwitchEdge {
  readonly kind: "switch";
  readonly byView: ReadonlyMap<ViewId, PlainEdge>;
  readonly default: PlainEdge | undefined;
}

export type Edge = PlainEdge | SwitchEdge;

/**
 * A constant child-to-parent matrix, or `at(seconds, out)` writing one that
 * varies with time. `accuracy` is the placement's 1σ in meters; 0 declares
 * it exact, and absent it is unstated (decision CS-1322).
 */
export function affine(
  spec: (
    | { matrix: ArrayLike<number>; at?: undefined }
    | { at: (seconds: number, out: Float64Array) => void; matrix?: undefined }
  ) & { accuracy?: number },
): AffineEdge {
  const { accuracy } = spec;
  if (accuracy !== undefined && !(Number.isFinite(accuracy) && accuracy >= 0)) {
    throw new RangeError(
      `affine: accuracy must be a finite number of meters, 0 or more, got ${accuracy}`,
    );
  }
  const stated = accuracy !== undefined ? { accuracy } : {};
  if (spec.at) {
    return { kind: "affine", matrix: undefined, at: spec.at, ...stated };
  }
  if (spec.matrix?.length !== 16) {
    throw new RangeError("affine: a matrix has 16 elements");
  }
  return {
    kind: "affine",
    matrix: Float64Array.from(spec.matrix),
    at: undefined,
    ...stated,
  };
}

export function curvilinear(spec: CurvilinearSpec): CurvilinearEdge {
  return { kind: "curvilinear", spec };
}

export function switchEdge(spec: {
  byView: ReadonlyMap<ViewId, PlainEdge>;
  default?: PlainEdge;
}): SwitchEdge {
  return { kind: "switch", byView: spec.byView, default: spec.default };
}

/** An edge resolved for one view, with which of a switch's alternatives it was. */
export interface ChosenEdge {
  readonly edge: PlainEdge;
  /** The index among the switch's alternatives (`byView`'s distinct values, then the default); undefined off a switch. */
  readonly choice: number | undefined;
}

export class TransformNode {
  /** Goes up whenever the node's edge or parameters change. */
  revision = 0;
  /** The number of nodes above this one. */
  readonly depth: number;

  constructor(
    readonly graph: TransformGraph,
    readonly name: string,
    readonly parent: TransformNode | undefined,
    readonly edge: Edge | undefined,
  ) {
    this.depth = parent ? parent.depth + 1 : 0;
  }
}

interface NodeValues {
  base: Record<string, number>;
  views: Map<ViewId, Record<string, number>>;
}

export class TransformGraph {
  private readonly held = new Map<TransformNode, NodeValues>();

  /** A node with no parent: a graph may hold several trees, but a route stays in one. */
  root(name: string): TransformNode {
    return new TransformNode(this, name, undefined, undefined);
  }

  /** A child of `parent` placed by `edge`. */
  add(name: string, parent: TransformNode, edge: Edge): TransformNode {
    this.own(parent);
    return new TransformNode(this, name, parent, ownEdge(edge));
  }

  /** Replaces a constant affine node's matrix. */
  setMatrix(node: TransformNode, matrix: ArrayLike<number>): void {
    this.own(node);
    const edge = node.edge;
    if (edge?.kind !== "affine" || !edge.matrix) {
      throw new Error(
        `setMatrix: "${node.name}" is not a constant affine node`,
      );
    }
    edge.matrix.set(matrix);
    node.revision++;
  }

  /** Says a node's edge changed in a way its own inputs don't show (a time-varying matrix's data). */
  invalidate(node: TransformNode): void {
    this.own(node);
    node.revision++;
  }

  /**
   * Sets parameters held by the graph for `node`, for every view, or with
   * `view` for that view only (which overrides). A name no alternative of
   * the node declares throws.
   */
  setParams(
    node: TransformNode,
    patch: Readonly<Record<string, number>>,
    view?: ViewId,
  ): void {
    this.own(node);
    const declared = new Set(
      curvilinearSpecs(node).flatMap((s) => Object.keys(s.params)),
    );
    for (const name of Object.keys(patch)) {
      if (!declared.has(name)) {
        throw new Error(`setParams: "${node.name}" has no parameter "${name}"`);
      }
    }
    let state = this.held.get(node);
    if (!state) {
      state = { base: {}, views: new Map() };
      this.held.set(node, state);
    }
    let target = state.base;
    if (view !== undefined) {
      target = state.views.get(view) ?? {};
      state.views.set(view, target);
    }
    Object.assign(target, patch);
    node.revision++;
  }

  /**
   * The parameter values `node`'s curvilinear edge has for `view`: its declared
   * starting values, then what the graph holds, then the view's override.
   */
  values(node: TransformNode, view?: ViewId): Params {
    const chosen = this.edgeFor(node, view).edge;
    if (chosen.kind !== "curvilinear") {
      return {};
    }
    const declared = chosen.spec.params;
    const state = this.held.get(node);
    const out: Record<string, number> = { ...declared };
    const layers = [
      state?.base,
      view === undefined ? undefined : state?.views.get(view),
    ];
    for (const layer of layers) {
      for (const name of Object.keys(layer ?? {})) {
        if (name in declared) {
          out[name] = layer![name]!;
        }
      }
    }
    return out;
  }

  /** The edge `node` has for `view`: a switch resolved, or the edge itself. */
  edgeFor(node: TransformNode, view?: ViewId): ChosenEdge {
    const edge = node.edge;
    if (!edge) {
      throw new Error(`"${node.name}" is a root: it has no edge`);
    }
    if (edge.kind !== "switch") {
      return { edge, choice: undefined };
    }
    const alternatives = [
      ...new Set([
        ...edge.byView.values(),
        ...(edge.default ? [edge.default] : []),
      ]),
    ];
    const picked =
      (view !== undefined ? edge.byView.get(view) : undefined) ?? edge.default;
    if (!picked) {
      throw new Error(
        `switch "${node.name}" has no choice for view ${String(view)} and no default`,
      );
    }
    return { edge: picked, choice: alternatives.indexOf(picked) };
  }

  private own(node: TransformNode): void {
    if (node.graph !== this) {
      throw new Error(`"${node.name}" belongs to another graph`);
    }
  }
}

function curvilinearSpecs(node: TransformNode): CurvilinearSpec[] {
  const edge = node.edge;
  if (!edge) {
    return [];
  }
  const all =
    edge.kind === "switch" ? [...edge.byView.values(), edge.default] : [edge];
  return all.flatMap((e) => (e?.kind === "curvilinear" ? [e.spec] : []));
}

/** A copy of an edge, so a node's matrix is its own; a switch's shared alternatives stay shared. */
function ownEdge(edge: Edge): Edge {
  const copies = new Map<PlainEdge, PlainEdge>();
  const own = (e: PlainEdge): PlainEdge => {
    let copy = copies.get(e);
    if (!copy) {
      copy =
        e.kind === "affine" && e.matrix
          ? affine({
              matrix: e.matrix,
              ...(e.accuracy !== undefined && { accuracy: e.accuracy }),
            })
          : e;
      copies.set(e, copy);
    }
    return copy;
  };
  if (edge.kind !== "switch") {
    return own(edge);
  }
  return {
    kind: "switch",
    byView: new Map([...edge.byView].map(([view, e]) => [view, own(e)])),
    default: edge.default && own(edge.default),
  };
}
