// The b-rep tiler (docs/design/breps-and-geometry-queries.md, "Order", step 9):
// USD's B-reps to a tileset 2.0 reads, with exact b-reps only at the finest
// level and coarse levels as plain meshes. Offline: it runs in Node or a
// worker and gives back files, writing nothing itself. A draft, like the
// extension it writes; nothing exports it yet.
//
// - **The tree.** B-reps are the atoms: one is never split across tiles. A
//   k-d split at the median of the b-reps' centers, along the longest axis
//   of their spread, until a tile holds at most `maxBrepsPerTile`; b-reps
//   whose centers coincide are split by their order.
// - **The finest level** (the leaves, geometric error 0): each b-rep as
//   BENTLEY_brep beside its fallback mesh, one primitive per b-rep,
//   tessellated within `fallbackShare` of its own size.
// - **Coarse levels** (every tile above a leaf, and always at least one): one
//   plain mesh of the tile's b-reps, no extension, tessellated within the
//   level's target: `coarseShare` of the tile's size, and at least twice its
//   children's error. A b-rep no larger than the target is left out, unless
//   it is part of a cluster of such b-reps that is larger (a pipe run, a
//   grid of fasteners): what a coarse tile leaves out is in clusters no
//   larger than its error, and any two small b-reps within the error of each
//   other share a cluster.
// - **The stated error.** A mesh's chordal error is the tessellator's bound
//   (the tolerance, or more where a face's grid cap raised it), plus, on a
//   trimmed face, the longest edge of its triangles: the tessellator keeps a
//   triangle by its center, so one can reach a cell past the trim, and a
//   cell's worth of the face can go uncovered beside it. A coarse level
//   tries coarse grids at trims first and takes the first whose cells are
//   within its target. Then float32 rounding: the tessellator's, and the
//   tile's own. A tile's geometric error is the largest error its meshes
//   state, and its box is the b-reps' grown by it.
// - **The tileset** is 3D Tiles 1.1's JSON with glTF content, which is what
//   2.0 reads of 3D Tiles 2.0 today: the b-rep travels in a glTF extension,
//   so the tileset itself needs no extension of its own. Content is glTF,
//   Y up, so 2.0 turns it upright as any tileset's; tile boxes are in the
//   tileset's Z-up axes. Everything is relative to a center, the b-reps'
//   middle in whole meters, which the root's transform adds back (after
//   `placement`); each tile below the root has its own center, its box's
//   middle in whole meters, which its transform adds back, so float32
//   positions keep their precision on a stage of any size.
//
// Every tile names its elements (tilerContent.ts): one feature per b-rep, with
// the b-rep's stable source ID, so a pick names it on any level.
//
// `tileUsd` places each b-rep by its prim's transform, composed from the
// prims' xformOps. It applies turns and moves only; a b-rep under a transform
// that scales, shears or mirrors is skipped with a reason. A turn authored in
// float32 passes, snapped to the nearest exact turn (RIGID_TOLERANCE).
//
// Not here: overrides for editing (hiding an element by its ID on every tile
// that holds it, a client's job); NURBS entries in the extension (CS-1736's
// answer, C), which the extension's schema and the client's split need
// first; and a work budget for the tiler's own tessellation, past the read's.
import type { BrepForm } from "./form.ts";
import { formBounds } from "./formBounds.ts";
import { faceTrim, tessellateBrep, type BrepMesh } from "./tessellate.ts";
import {
  placeForm,
  rigidForm,
  writeTileGlb,
  type TilePart,
  type UpAxis,
} from "./tilerContent.ts";
import {
  BrepSource,
  type FromUsdOptions,
  type UsdBrepResult,
  type UsdPrimLike,
} from "./usd.ts";

export type { UpAxis } from "./tilerContent.ts";

type Vec3 = [number, number, number];

/** One b-rep to tile, with its stable source ID. */
export interface BrepTileInput {
  readonly id: string;
  /** In the stage's axes (`BrepTilerOptions.upAxis`), m. */
  readonly form: BrepForm;
}

/** How the tiler builds its levels. */
export interface BrepTilerOptions {
  /**
   * The stage's up axis. Required, as `metersPerUnit` is: the caller passes
   * the stage's `upAxis`, or USD's fallback, "Y", when the stage sets none,
   * since a guess turns a model on its side without a sign.
   */
  readonly upAxis: UpAxis;
  /** The finest level's fallback meshes: their chordal error, as a share of each b-rep's size (its box's diagonal). Default 0.001. */
  readonly fallbackShare?: number;
  /** A coarse level's chordal error, as a share of its tile's size. Default 0.01. */
  readonly coarseShare?: number;
  /** The most b-reps in a tile of the finest level. Default 16. */
  readonly maxBrepsPerTile?: number;
  /** Where the tileset goes: 16 numbers, column-major, a turn and a move (no scale, shear or mirror; float32's rounding is allowed, and snapped to the nearest turn), before the center is added back. Default: the identity. */
  readonly placement?: ArrayLike<number>;
}

/** What one tile holds. */
export interface BrepTileReport {
  /** Its content's URI, relative to the tileset; undefined when every b-rep under it is too small for its level. */
  readonly uri: string | undefined;
  /** Its depth: 0 at the root. */
  readonly depth: number;
  /** "brep": the finest level, b-reps beside fallback meshes; "mesh": a coarse level. */
  readonly kind: "brep" | "mesh";
  /** B-reps it draws, and those left out as smaller than its error. */
  readonly breps: number;
  readonly dropped: number;
  readonly triangles: number;
  /** Its geometric error, m: 0 at the finest level, where the b-rep is exact. */
  readonly geometricError: number;
  /** How far its triangles may be from the b-reps' surfaces, m, float32 rounding included. */
  readonly chordalError: number;
  /** What its content is relative to, from the tileset's center, in glTF's axes, m: [0, 0, 0] at the root. */
  readonly center: readonly [number, number, number];
}

/** A tileset, as files. */
export interface BrepTileset {
  /** `tileset.json` and each tile's `.glb`, by path relative to the tileset. */
  readonly files: ReadonlyMap<string, Uint8Array>;
  /** The tileset's JSON, as `tileset.json` holds it. */
  readonly json: TilesetJson;
  readonly tiles: readonly BrepTileReport[];
  /** B-reps that aren't in the tileset, with a reason in fixed words. */
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
  /** The center the content is relative to, in glTF's axes, m: what each form was moved by. */
  readonly center: readonly [number, number, number];
}

/** The parts of 3D Tiles' JSON the tiler writes. */
export interface TileJson {
  boundingVolume: { box: number[] };
  geometricError: number;
  refine: "REPLACE";
  transform?: number[];
  content?: { uri: string };
  children?: TileJson[];
}

export interface TilesetJson {
  asset: { version: "1.1" };
  geometricError: number;
  root: TileJson;
}

const DEFAULT_FALLBACK_SHARE = 1e-3;
const DEFAULT_COARSE_SHARE = 1e-2;
const DEFAULT_MAX_BREPS = 16;
/** The k-d tree's deepest split by position; past it, b-reps are split by their order. */
const MAX_DEPTH = 32;
/** Grid cells per side tried at a trimmed face, coarsest first; the last is the tessellator's default. */
const TRIM_GRIDS = [2, 4, 8, 16, 32, 48] as const;
/** float32's unit roundoff: a value rounds by at most this share of itself. */
const FLOAT32_ROUNDOFF = 2 ** -24;

/** A mesh, and how far it may be from its b-rep, m, before float32 rounding. */
interface Fitted {
  readonly mesh: BrepMesh;
  readonly error: number;
}

/** A b-rep placed for the tiles. */
interface Item {
  readonly id: string;
  /** In glTF's axes, relative to the center. */
  readonly form: BrepForm;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly mid: Vec3;
  readonly size: number;
  /** 1 for each trimmed face; undefined when none is. */
  readonly trimmed: Uint8Array | undefined;
  /** Its fallback mesh. */
  readonly fitted: Fitted;
}

interface Node {
  readonly items: readonly Item[];
  readonly children: readonly Node[];
  readonly leaf: boolean;
}

function checkOptions(options: BrepTilerOptions): Required<
  Omit<BrepTilerOptions, "placement">
> & {
  placement: number[] | undefined;
} {
  if (options?.upAxis !== "Y" && options?.upAxis !== "Z") {
    throw new TypeError(
      'tileBreps: options.upAxis is required and must be "Y" or "Z" (the stage\'s, or USD\'s fallback "Y")',
    );
  }
  const share = (value: number | undefined, fallback: number, name: string) => {
    const v = value ?? fallback;
    if (!(v > 0 && v < 1)) {
      throw new TypeError(`tileBreps: options.${name} must be between 0 and 1`);
    }
    return v;
  };
  const maxBrepsPerTile = options.maxBrepsPerTile ?? DEFAULT_MAX_BREPS;
  if (!(Number.isInteger(maxBrepsPerTile) && maxBrepsPerTile >= 1)) {
    throw new TypeError(
      "tileBreps: options.maxBrepsPerTile must be a whole number, 1 or more",
    );
  }
  let placement: number[] | undefined;
  if (options.placement !== undefined) {
    placement = Array.from(options.placement);
    if (placement.length !== 16 || !placement.every(Number.isFinite)) {
      throw new TypeError(
        "tileBreps: options.placement must be 16 finite numbers",
      );
    }
    if (!isRigid(placement)) {
      throw new TypeError(
        "tileBreps: options.placement must be a turn and a move, with no scale, shear or mirror",
      );
    }
    placement = nearestTurn(placement);
  }
  return {
    upAxis: options.upAxis,
    fallbackShare: share(
      options.fallbackShare,
      DEFAULT_FALLBACK_SHARE,
      "fallbackShare",
    ),
    coarseShare: share(
      options.coarseShare,
      DEFAULT_COARSE_SHARE,
      "coarseShare",
    ),
    maxBrepsPerTile,
    placement,
  };
}

/** A box from the stage's axes to glTF's: (x, y, z) to (x, z, −y) for Z up. */
function boxToGltf(
  min: readonly number[],
  max: readonly number[],
  upAxis: UpAxis,
): { min: Vec3; max: Vec3 } {
  return upAxis === "Z"
    ? { min: [min[0]!, min[2]!, -max[1]!], max: [max[0]!, max[2]!, -min[1]!] }
    : { min: [min[0]!, min[1]!, min[2]!], max: [max[0]!, max[1]!, max[2]!] };
}

/** A glTF point in the tileset's axes (Z up), as 2.0 turns content upright: (x, y, z) to (x, −z, y). */
function gltfToTiles(p: readonly number[]): Vec3 {
  return [p[0]! + 0, 0 - p[2]!, p[1]! + 0];
}

const diagonal = (min: readonly number[], max: readonly number[]) =>
  Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!);

/** A 3D Tiles box, in the tileset's axes, around a glTF box grown by `pad`. */
function tileBox(min: Vec3, max: Vec3, pad: number): number[] {
  const a = gltfToTiles([min[0], min[1], max[2]]);
  const b = gltfToTiles([max[0], max[1], min[2]]);
  const center = [0, 1, 2].map((k) => (a[k]! + b[k]!) / 2);
  const half = [0, 1, 2].map((k) => (b[k]! - a[k]!) / 2 + pad);
  return [
    center[0]!,
    center[1]!,
    center[2]!,
    half[0]!,
    0,
    0,
    0,
    half[1]!,
    0,
    0,
    0,
    half[2]!,
  ];
}

function union(items: readonly { readonly min: Vec3; readonly max: Vec3 }[]): {
  min: Vec3;
  max: Vec3;
} {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const item of items) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, item.min[k]!);
      max[k] = Math.max(max[k]!, item.max[k]!);
    }
  }
  return { min, max };
}

/**
 * The k-d tree: a leaf holds at most `most` b-reps. B-reps whose centers
 * coincide, or past MAX_DEPTH, are split in halves by their order, so the
 * tree is at most MAX_DEPTH + log₂ n deep.
 */
function build(items: Item[], most: number, depth: number): Node {
  if (items.length <= most) {
    return { items, children: [], leaf: true };
  }
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const item of items) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, item.mid[k]!);
      hi[k] = Math.max(hi[k]!, item.mid[k]!);
    }
  }
  const spread = [0, 1, 2].map((k) => hi[k]! - lo[k]!);
  const axis = spread.indexOf(Math.max(...spread));
  // Array.prototype.sort is stable: equal centers keep the input's order.
  const sorted =
    spread[axis]! > 0 && depth < MAX_DEPTH
      ? [...items].sort((a, b) => a.mid[axis]! - b.mid[axis]!)
      : items;
  const half = Math.ceil(sorted.length / 2);
  return {
    items,
    children: [
      build(sorted.slice(0, half), most, depth + 1),
      build(sorted.slice(half), most, depth + 1),
    ],
    leaf: false,
  };
}

/**
 * How far a turn may miss: its columns' dot products from 1 and 0, and its
 * last row from (0, 0, 0, 1). A transform authored in float32, or printed to
 * 7 digits, misses by up to about 10⁻⁷ (a 45° turn rounded to float32: 3.4 ×
 * 10⁻⁸; a float32 scale of 0.01 under a scale of 100: 4.5 × 10⁻⁸), so this is
 * ten times that. A real scale, shear or mirror misses by far more. What
 * passes is snapped to the nearest turn (`nearestTurn`), which moves a point
 * by a few millionths at most of its distance from the transform's origin.
 */
const RIGID_TOLERANCE = 1e-6;
/** Newton steps toward the nearest turn: each squares the miss, so from 10⁻⁶ three reach float64's rounding. */
const TURN_STEPS = 4;

/** Whether a column-major 4 × 4 matrix is a turn and a move, within RIGID_TOLERANCE: orthonormal columns, a positive determinant, and (0, 0, 0, 1) as its last row. */
function isRigid(m: ArrayLike<number>): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= RIGID_TOLERANCE;
  if (!(
    near(m[3]!, 0) &&
    near(m[7]!, 0) &&
    near(m[11]!, 0) &&
    near(m[15]!, 1)
  )) {
    return false;
  }
  const column = (c: number) => [m[c * 4]!, m[c * 4 + 1]!, m[c * 4 + 2]!];
  const [x, y, z] = [column(0), column(1), column(2)];
  const dot = (a: number[], b: number[]) =>
    a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const det =
    x[0]! * (y[1]! * z[2]! - y[2]! * z[1]!) -
    y[0]! * (x[1]! * z[2]! - x[2]! * z[1]!) +
    z[0]! * (x[1]! * y[2]! - x[2]! * y[1]!);
  return (
    near(dot(x, x), 1) &&
    near(dot(y, y), 1) &&
    near(dot(z, z), 1) &&
    near(dot(x, y), 0) &&
    near(dot(y, z), 0) &&
    near(dot(z, x), 0) &&
    det > 0
  );
}

/**
 * A matrix `isRigid` passed, snapped to the nearest turn (its polar
 * decomposition's rotation) with its move kept and (0, 0, 0, 1) as its last
 * row, so a form's frames stay unit and orthogonal. Newton's iteration
 * M ← (M + M⁻ᵀ) / 2, where M⁻ᵀ's columns are y × z, z × x and x × y over the
 * determinant. An exact turn comes back within float64 rounding, and the
 * identity exactly.
 */
function nearestTurn(m: ArrayLike<number>): number[] {
  const cross = (a: number[], b: number[]) => [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  let x = [m[0]!, m[1]!, m[2]!];
  let y = [m[4]!, m[5]!, m[6]!];
  let z = [m[8]!, m[9]!, m[10]!];
  for (let step = 0; step < TURN_STEPS; step++) {
    const [cx, cy, cz] = [cross(y, z), cross(z, x), cross(x, y)];
    const det = x[0]! * cx[0]! + x[1]! * cx[1]! + x[2]! * cx[2]!;
    x = x.map((v, k) => (v + cx[k]! / det) / 2);
    y = y.map((v, k) => (v + cy[k]! / det) / 2);
    z = z.map((v, k) => (v + cz[k]! / det) / 2);
  }
  return [...x, 0, ...y, 0, ...z, 0, m[12]!, m[13]!, m[14]!, 1];
}

/** 1 for each face of the form that is trimmed, where the tessellator keeps a triangle by its center; undefined when none is. */
function trimmedFaces(form: BrepForm): Uint8Array | undefined {
  const faces = form.faceSurface.length;
  const out = new Uint8Array(faces);
  let any = false;
  for (let face = 0; face < faces; face++) {
    if (faceTrim(form, face)?.trimmed) {
      out[face] = 1;
      any = true;
    }
  }
  return any ? out : undefined;
}

/**
 * The trim's term: the longest edge of a triangle on a trimmed face, m. A
 * kept triangle's center is inside the trim, so each of its points is within
 * this of a point of the face (plus the tessellator's bound); and a point of
 * the face whose own triangle was dropped is within it of a kept neighbor's
 * vertex, where the trim is wider than a cell. Also whether every trimmed
 * face kept a triangle.
 */
function trimTerm(
  mesh: BrepMesh,
  trimmed: Uint8Array,
): { term: number; everyFace: boolean } {
  const { positions: p, indices, featureIds } = mesh.faces;
  const drawn = new Uint8Array(trimmed.length);
  const edge = (a: number, b: number) =>
    Math.hypot(
      p[a * 3]! - p[b * 3]!,
      p[a * 3 + 1]! - p[b * 3 + 1]!,
      p[a * 3 + 2]! - p[b * 3 + 2]!,
    );
  let term = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]!;
    const face = featureIds[a]!;
    if (trimmed[face] !== 1) {
      continue;
    }
    drawn[face] = 1;
    const b = indices[t + 1]!;
    const c = indices[t + 2]!;
    term = Math.max(term, edge(a, b), edge(b, c), edge(c, a));
  }
  return {
    term,
    everyFace: trimmed.every((flag, face) => flag === 0 || drawn[face] === 1),
  };
}

/**
 * A b-rep's mesh within `tolerance`, with the error it states before float32
 * rounding: the tessellator's bound, plus the trim's term on a trimmed face.
 * At a trim, the coarsest grid of TRIM_GRIDS whose cells are within the
 * tolerance and that keeps a triangle on every trimmed face; else the
 * finest, with its larger error stated.
 */
function fit(
  form: BrepForm,
  trimmed: Uint8Array | undefined,
  tolerance: number,
): Fitted {
  if (!trimmed) {
    const mesh = tessellateBrep(form, { tolerance });
    return { mesh, error: mesh.error };
  }
  let fitted: Fitted | undefined;
  for (const trimGrid of TRIM_GRIDS) {
    const mesh = tessellateBrep(form, { tolerance, trimGrid });
    const { term, everyFace } = trimTerm(mesh, trimmed);
    fitted = { mesh, error: mesh.error + term };
    if (term <= tolerance && everyFace) {
      break;
    }
  }
  return fitted!;
}

/**
 * What a coarse level draws, in the input's order: every b-rep larger than
 * `target`, and every smaller one in a cluster larger than it. Clusters join
 * small b-reps in a grid of cells 2 × `target` wide: those in one cell, and
 * those in neighboring cells whose boxes come within `target` of each other.
 * So any two small b-reps within `target` of each other share a cluster, and
 * what the level leaves out is in clusters no larger than `target`. Joining
 * more than that only keeps more.
 */
function keptAt(items: readonly Item[], target: number): Item[] {
  const keep = new Set<Item>();
  const cells = new Map<
    string,
    { at: Vec3; items: Item[]; min: Vec3; max: Vec3; parent: string }
  >();
  const width = 2 * target;
  for (const item of items) {
    if (item.size > target) {
      keep.add(item);
      continue;
    }
    const at = item.mid.map((v) => Math.floor(v / width)) as Vec3;
    const key = at.join();
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        at,
        items: [],
        min: [...item.min],
        max: [...item.max],
        parent: key,
      };
      cells.set(key, cell);
    }
    cell.items.push(item);
    for (let k = 0; k < 3; k++) {
      cell.min[k] = Math.min(cell.min[k]!, item.min[k]!);
      cell.max[k] = Math.max(cell.max[k]!, item.max[k]!);
    }
  }
  const find = (key: string): string => {
    let k = key;
    while (cells.get(k)!.parent !== k) {
      const up = cells.get(k)!.parent;
      cells.get(k)!.parent = cells.get(up)!.parent;
      k = up;
    }
    return k;
  };
  const gap = (a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }) =>
    Math.hypot(
      ...[0, 1, 2].map((k) =>
        Math.max(0, a.min[k]! - b.max[k]!, b.min[k]! - a.max[k]!),
      ),
    );
  for (const [key, cell] of cells) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const other = cells.get(
            [cell.at[0] + dx, cell.at[1] + dy, cell.at[2] + dz].join(),
          );
          if (other && other !== cell && gap(cell, other) <= target) {
            const a = find(key);
            const b = find(other.parent);
            if (a !== b) {
              cells.get(a)!.parent = b;
            }
          }
        }
      }
    }
  }
  const clusters = new Map<string, { min: Vec3; max: Vec3; items: Item[] }>();
  for (const [key, cell] of cells) {
    const root = find(key);
    const cluster = clusters.get(root);
    if (!cluster) {
      clusters.set(root, {
        min: [...cell.min],
        max: [...cell.max],
        items: [...cell.items],
      });
      continue;
    }
    cluster.items.push(...cell.items);
    for (let k = 0; k < 3; k++) {
      cluster.min[k] = Math.min(cluster.min[k]!, cell.min[k]!);
      cluster.max[k] = Math.max(cluster.max[k]!, cell.max[k]!);
    }
  }
  for (const cluster of clusters.values()) {
    if (diagonal(cluster.min, cluster.max) > target) {
      cluster.items.forEach((item) => keep.add(item));
    }
  }
  return items.filter((item) => keep.has(item));
}

/**
 * A mesh's triangles as one part, relative to `center` (glTF's axes, m),
 * each vertex naming `feature`; and the float32 rounding of its positions,
 * m: the tessellator's (relative to the mesh's origin) and the part's own.
 */
function partOf(
  mesh: BrepMesh,
  feature: number,
  center: Vec3,
): { part: TilePart; rounding: number } {
  const { positions, normals, indices } = mesh.faces;
  const out = new Float32Array(positions.length);
  const largest = [0, 0, 0];
  let own = 0;
  for (let i = 0; i < positions.length; i += 3) {
    let squared = 0;
    for (let k = 0; k < 3; k++) {
      const p = positions[i + k]!;
      largest[k] = Math.max(largest[k]!, Math.abs(p));
      const exact = mesh.origin[k]! + p - center[k]!;
      out[i + k] = exact;
      squared += (out[i + k]! - exact) ** 2;
    }
    own = Math.max(own, Math.sqrt(squared));
  }
  const tessellator =
    FLOAT32_ROUNDOFF * Math.hypot(largest[0]!, largest[1]!, largest[2]!);
  return {
    part: {
      positions: out,
      normals,
      indices,
      features: new Uint32Array(positions.length / 3).fill(feature),
    },
    rounding: own + tessellator,
  };
}

/** Parts joined into one primitive. */
function joinParts(parts: readonly TilePart[]): TilePart {
  let vertices = 0;
  let indexCount = 0;
  for (const part of parts) {
    vertices += part.positions.length / 3;
    indexCount += part.indices.length;
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const features = new Uint32Array(vertices);
  const indices = new Uint32Array(indexCount);
  let v = 0;
  let at = 0;
  for (const part of parts) {
    positions.set(part.positions, v * 3);
    normals.set(part.normals, v * 3);
    features.set(part.features, v);
    for (let i = 0; i < part.indices.length; i++) {
      indices[at + i] = part.indices[i]! + v;
    }
    v += part.positions.length / 3;
    at += part.indices.length;
  }
  return { positions, normals, indices, features };
}

/** Column-major 4 × 4 product a·b. */
function multiply(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[k * 4 + r]! * b[c * 4 + k]!;
      }
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

/**
 * Tiles b-reps: a tileset whose finest level holds each b-rep as
 * BENTLEY_brep beside a fallback mesh, with coarse levels above it as plain
 * meshes (the file's comment says how). A b-rep that can't be bounded or
 * tessellated, or that has no area, is skipped with a reason. Throws a
 * `TypeError` for options it can't use, and an `Error` when nothing is left
 * to tile.
 */
export function tileBreps(
  inputs: readonly BrepTileInput[],
  options: BrepTilerOptions,
): BrepTileset {
  const o = checkOptions(options);
  const skipped: { id: string; reason: string }[] = [];

  // Bounds, in glTF's axes.
  const bounded: { id: string; form: BrepForm; min: Vec3; max: Vec3 }[] = [];
  for (const { id, form } of inputs) {
    let box: { min: Vec3; max: Vec3 };
    try {
      const b = formBounds(form);
      box = boxToGltf(b.min, b.max, o.upAxis);
    } catch {
      skipped.push({ id, reason: "its bounds could not be found" });
      continue;
    }
    if (![...box.min, ...box.max].every(Number.isFinite)) {
      skipped.push({ id, reason: "it has no finite bounds" });
      continue;
    }
    bounded.push({ id, form, ...box });
  }
  if (bounded.length === 0) {
    throw new Error("tileBreps: no b-rep to tile");
  }

  // The center, in whole meters, and each form moved by it.
  const all = union(bounded);
  const center: Vec3 = [0, 1, 2].map(
    (k) => Math.round((all.min[k]! + all.max[k]!) / 2) + 0,
  ) as Vec3;
  const items: Item[] = [];
  for (const b of bounded) {
    const min = [0, 1, 2].map((k) => b.min[k]! - center[k]!) as Vec3;
    const max = [0, 1, 2].map((k) => b.max[k]! - center[k]!) as Vec3;
    const size = diagonal(min, max);
    if (!(size > 0)) {
      skipped.push({ id: b.id, reason: "it has no extent" });
      continue;
    }
    const form = placeForm(b.form, o.upAxis, center);
    let trimmed: Uint8Array | undefined;
    let fitted: Fitted;
    try {
      trimmed = trimmedFaces(form);
      fitted = fit(form, trimmed, o.fallbackShare * size);
    } catch {
      skipped.push({ id: b.id, reason: "it could not be tessellated" });
      continue;
    }
    if (fitted.mesh.faces.indices.length === 0) {
      skipped.push({ id: b.id, reason: "its faces gave no triangles" });
      continue;
    }
    const mid = [0, 1, 2].map((k) => (min[k]! + max[k]!) / 2) as Vec3;
    items.push({ id: b.id, form, min, max, mid, size, trimmed, fitted });
  }
  if (items.length === 0) {
    throw new Error("tileBreps: no b-rep to tile");
  }

  // The tree, with a coarse level above a lone leaf.
  let root = build(items, o.maxBrepsPerTile, 0);
  if (root.leaf) {
    root = { items, children: [root], leaf: false };
  }

  const files = new Map<string, Uint8Array>();
  const tiles: BrepTileReport[] = [];
  let count = 0;
  // Children first, for their errors; numbered in the order tiles are made.
  // Each tile below the root is relative to its own center, its box's middle
  // in whole meters, which its transform adds back to its parent's.
  const write = (
    node: Node,
    depth: number,
    parentCenter: Vec3,
  ): { json: TileJson; error: number } => {
    const box = union(node.items);
    const own: Vec3 =
      depth === 0
        ? [0, 0, 0]
        : ([0, 1, 2].map(
            (k) => Math.round((box.min[k]! + box.max[k]!) / 2) + 0,
          ) as Vec3);
    const children = node.children.map((child) => write(child, depth + 1, own));
    const local = {
      min: [0, 1, 2].map((k) => box.min[k]! - own[k]!) as Vec3,
      max: [0, 1, 2].map((k) => box.max[k]! - own[k]!) as Vec3,
    };
    const move = gltfToTiles([0, 1, 2].map((k) => own[k]! - parentCenter[k]!));
    const transform = move.some((v) => v !== 0)
      ? { transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...move, 1] }
      : {};
    if (node.leaf) {
      const parts = node.items.map((item, i) => {
        const { part, rounding } = partOf(item.fitted.mesh, i, own);
        return {
          ...part,
          brep: i,
          name: item.id,
          chordalError: item.fitted.error + rounding,
        };
      });
      const chordalError = Math.max(...parts.map((p) => p.chordalError));
      const uri = `tiles/${count++}.glb`;
      files.set(
        uri,
        writeTileGlb({
          parts,
          elements: node.items.map((i) => i.id),
          breps: node.items.map((i) => placeForm(i.form, "Y", own)),
          chordalError,
        }),
      );
      tiles.push({
        uri,
        depth,
        kind: "brep",
        breps: node.items.length,
        dropped: 0,
        triangles: parts.reduce((n, p) => n + p.indices.length / 3, 0),
        geometricError: 0,
        chordalError,
        center: own,
      });
      return {
        json: {
          boundingVolume: { box: tileBox(local.min, local.max, chordalError) },
          geometricError: 0,
          refine: "REPLACE",
          ...transform,
          content: { uri },
        },
        error: chordalError,
      };
    }
    // A coarse level: within its share of its size, and at least twice its children's error.
    const target = Math.max(
      o.coarseShare * diagonal(box.min, box.max),
      ...children.map((c) => 2 * c.error),
    );
    const kept = keptAt(node.items, target);
    let error = target;
    const parts: TilePart[] = [];
    kept.forEach((item, i) => {
      // A b-rep the coarse grid can't draw keeps its finest mesh.
      let fitted = item.fitted;
      try {
        const coarse = fit(item.form, item.trimmed, target);
        if (coarse.mesh.faces.indices.length > 0) {
          fitted = coarse;
        }
      } catch {
        // The finest mesh stands.
      }
      const { part, rounding } = partOf(fitted.mesh, i, own);
      error = Math.max(error, fitted.error + rounding);
      parts.push(part);
    });
    let uri: string | undefined;
    let triangles = 0;
    if (parts.length > 0) {
      const part = joinParts(parts);
      triangles = part.indices.length / 3;
      uri = `tiles/${count++}.glb`;
      files.set(
        uri,
        writeTileGlb({
          parts: [part],
          elements: kept.map((i) => i.id),
          chordalError: error,
        }),
      );
    }
    tiles.push({
      uri,
      depth,
      kind: "mesh",
      breps: kept.length,
      dropped: node.items.length - kept.length,
      triangles,
      geometricError: error,
      chordalError: error,
      center: own,
    });
    return {
      json: {
        boundingVolume: { box: tileBox(local.min, local.max, error) },
        geometricError: error,
        refine: "REPLACE",
        ...transform,
        ...(uri !== undefined ? { content: { uri } } : {}),
        children: children.map((c) => c.json),
      },
      error,
    };
  };
  const top = write(root, 0, [0, 0, 0]);

  // The root's transform: the placement, then the center added back.
  const offset = gltfToTiles(center);
  const translate = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...offset, 1];
  const moved = offset.some((v) => v !== 0);
  if (o.placement || moved) {
    top.json.transform = o.placement
      ? multiply(o.placement, translate)
      : translate;
  }
  const json: TilesetJson = {
    asset: { version: "1.1" },
    geometricError: Math.max(diagonal(all.min, all.max), 2 * top.error),
    root: top.json,
  };
  files.set("tileset.json", new TextEncoder().encode(JSON.stringify(json)));
  return { files, json, tiles, skipped, center };
}

// ---------------------------------------------------------------- USD

/** The most xformOps one prim's xformOpOrder may name. */
const MAX_XFORM_OPS = 64;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A prim's world transform (column-major, the stage's units and axes), or why there is none. */
type PrimPlacement =
  { readonly matrix: readonly number[] } | { readonly reason: string };

const UNREADABLE = "its prim's transform could not be read";
const NOT_RIGID =
  "its prim's transform scales, shears or mirrors it, which the tiler doesn't apply";

/** The numbers of a value, flattened: a number, nested arrays of numbers, a typed array, or the subset reader's `{ kind: "array", data }`; undefined past `most`. */
function numbersOf(value: unknown, most: number): number[] | undefined {
  const out: number[] = [];
  const add = (v: unknown, depth: number): boolean => {
    if (typeof v === "number") {
      out.push(v);
      return out.length <= most;
    }
    if (depth > 2) {
      return false;
    }
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
      return Array.from(v as unknown as ArrayLike<number>).every((x) =>
        add(Number(x), depth + 1),
      );
    }
    if (Array.isArray(v)) {
      return v.length <= most && v.every((x) => add(x, depth + 1));
    }
    if (typeof v === "object" && v !== null && "kind" in v && "data" in v) {
      const wrapped = v as { kind: unknown; data: unknown };
      return wrapped.kind === "array" && add(wrapped.data, depth + 1);
    }
    return false;
  };
  return add(value, 0) && out.every(Number.isFinite) ? out : undefined;
}

/** A turn about axis 0, 1 or 2 by `degrees`, column-major. */
function turnAbout(axis: number, degrees: number): number[] {
  const r = (degrees * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const m = [...IDENTITY];
  const [i, j] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1];
  m[i * 4 + i] = c;
  m[j * 4 + j] = c;
  m[i * 4 + j] = s;
  m[j * 4 + i] = -s;
  return m;
}

/** The inverse of an affine column-major matrix, or undefined when it is singular. */
function inverseAffine(m: readonly number[]): number[] | undefined {
  const [a, b, c, d, e, f, g, h, i] = [
    m[0]!,
    m[4]!,
    m[8]!,
    m[1]!,
    m[5]!,
    m[9]!,
    m[2]!,
    m[6]!,
    m[10]!,
  ];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!(Math.abs(det) > 0) || !Number.isFinite(det)) {
    return undefined;
  }
  // Rows of the inverse 3 × 3.
  const r = [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
  const t = [m[12]!, m[13]!, m[14]!];
  const out = [...IDENTITY];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[col * 4 + row] = r[row]![col]!;
    }
    out[12 + row] = -(
      r[row]![0]! * t[0]! +
      r[row]![1]! * t[1]! +
      r[row]![2]! * t[2]!
    );
  }
  return out;
}

/**
 * One xformOp's matrix, column-major, or undefined when it can't be read.
 * Ops are USD's: translate, scale, rotateX, rotateY, rotateZ, the six
 * rotateXYZ orders (angles in X, Y, Z order, in degrees, the first letter's
 * turn applied first), orient (a quaternion, real part first) and transform
 * (a matrix4d, row-major for row vectors: the same 16 numbers as column-major
 * for column vectors), with an optional suffix and `!invert!`.
 */
function opMatrix(prim: UsdPrimLike, name: string): number[] | undefined {
  const invert = name.startsWith("!invert!");
  const attribute = invert ? name.slice("!invert!".length) : name;
  const parts = attribute.split(":");
  if (parts[0] !== "xformOp" || parts.length < 2) {
    return undefined;
  }
  const type = parts[1]!;
  const values = numbersOf(prim.props.get(attribute)?.value, 16);
  if (!values) {
    return undefined;
  }
  let m: number[] | undefined;
  if (type === "translate" && values.length === 3) {
    m = [...IDENTITY];
    m[12] = values[0]!;
    m[13] = values[1]!;
    m[14] = values[2]!;
  } else if (type === "scale" && values.length === 3) {
    m = [...IDENTITY];
    m[0] = values[0]!;
    m[5] = values[1]!;
    m[10] = values[2]!;
  } else if (/^rotate[XYZ]$/.test(type) && values.length === 1) {
    m = turnAbout("XYZ".indexOf(type[6]!), values[0]!);
  } else if (
    /^rotate(XYZ|XZY|YXZ|YZX|ZXY|ZYX)$/.test(type) &&
    values.length === 3
  ) {
    m = [...IDENTITY];
    for (const letter of type.slice(6)) {
      const axis = "XYZ".indexOf(letter);
      m = multiply(turnAbout(axis, values[axis]!), m);
    }
  } else if (type === "orient" && values.length === 4) {
    const [w, x, y, z] = values as [number, number, number, number];
    const n = Math.hypot(w, x, y, z);
    if (!(n > 0)) {
      return undefined;
    }
    const [qw, qx, qy, qz] = [w / n, x / n, y / n, z / n];
    m = [
      1 - 2 * (qy * qy + qz * qz),
      2 * (qx * qy + qw * qz),
      2 * (qx * qz - qw * qy),
      0,
      2 * (qx * qy - qw * qz),
      1 - 2 * (qx * qx + qz * qz),
      2 * (qy * qz + qw * qx),
      0,
      2 * (qx * qz + qw * qy),
      2 * (qy * qz - qw * qx),
      1 - 2 * (qx * qx + qy * qy),
      0,
      0,
      0,
      0,
      1,
    ];
  } else if (type === "transform" && values.length === 16) {
    m = values;
  }
  if (!m) {
    return undefined;
  }
  return invert ? inverseAffine(m) : m;
}

/** A prim's own transform from its xformOpOrder, and whether it resets its parent's; undefined when it can't be read. */
function localTransform(
  prim: UsdPrimLike,
): { matrix: number[]; reset: boolean } | undefined {
  const order = prim.props.get("xformOpOrder")?.value;
  if (order === undefined) {
    return { matrix: [...IDENTITY], reset: false };
  }
  if (
    !Array.isArray(order) ||
    order.length > MAX_XFORM_OPS ||
    !order.every((name) => typeof name === "string")
  ) {
    return undefined;
  }
  let matrix = [...IDENTITY];
  let reset = false;
  for (const [i, name] of (order as string[]).entries()) {
    if (name === "!resetXformStack!") {
      if (i !== 0) {
        return undefined;
      }
      reset = true;
      continue;
    }
    const op = opMatrix(prim, name);
    if (!op) {
      return undefined;
    }
    // The first op is outermost: a point takes the last op first.
    matrix = multiply(matrix, op);
  }
  return { matrix, reset };
}

/**
 * Every prim's world transform, by path: the composition of its own and its
 * ancestors' xformOps, with the move scaled to meters. A prim whose transform
 * can't be read, or that isn't a turn and a move, has a reason instead, and
 * so does every prim under it that doesn't reset the stack.
 */
function primPlacements(
  root: UsdPrimLike,
  metersPerUnit: number,
): Map<string, PrimPlacement> {
  const out = new Map<string, PrimPlacement>();
  const stack: { prim: UsdPrimLike; parent: PrimPlacement }[] = [
    { prim: root, parent: { matrix: IDENTITY } },
  ];
  while (stack.length > 0) {
    const { prim, parent } = stack.pop()!;
    const local = localTransform(prim);
    let placement: PrimPlacement;
    if (!local) {
      placement = { reason: UNREADABLE };
    } else if (local.reset) {
      placement = { matrix: local.matrix };
    } else if ("reason" in parent) {
      placement = parent;
    } else {
      placement = { matrix: multiply(parent.matrix, local.matrix) };
    }
    out.set(prim.path, placement);
    for (const child of prim.children) {
      stack.push({ prim: child, parent: placement });
    }
  }
  // Each one's move in meters, and the ones that aren't a turn and a move refused.
  for (const [path, placement] of out) {
    if ("reason" in placement) {
      continue;
    }
    const m = [...placement.matrix];
    for (const k of [12, 13, 14]) {
      m[k] = m[k]! * metersPerUnit;
    }
    out.set(
      path,
      !m.every(Number.isFinite)
        ? { reason: UNREADABLE }
        : isRigid(m)
          ? { matrix: nearestTurn(m) }
          : { reason: NOT_RIGID },
    );
  }
  return out;
}

/** What `tileUsd` read and what it tiled. */
export interface UsdTilesResult {
  readonly read: UsdBrepResult;
  /** Undefined when the stage held no b-rep to tile. */
  readonly tiles: BrepTileset | undefined;
  /** B-reps read but not tiled, with a reason in fixed words: their prims' transforms, and what `tileBreps` skipped. `tiles.skipped` holds the same. */
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
}

/**
 * USD's B-reps to tiles: `BrepSource.fromUsd` reads the composed stage (its
 * options: `metersPerUnit`, a budget, a healer), each b-rep is placed by its
 * prim's world transform (a turn and a move; any other is skipped with a
 * reason), and `tileBreps` tiles the rest. Each b-rep's ID is its prim's
 * path and its index in the prim, as `<path>#<index>`: the file's own text,
 * which a host escapes before it shows it.
 */
export async function tileUsd(
  root: UsdPrimLike,
  options: FromUsdOptions & BrepTilerOptions,
): Promise<UsdTilesResult> {
  checkOptions(options); // before the read, so a missing upAxis costs nothing
  const read = await BrepSource.fromUsd(root, options);
  const placements = primPlacements(root, options.metersPerUnit);
  const skipped: { id: string; reason: string }[] = [];
  const inputs: BrepTileInput[] = [];
  for (const b of read.breps) {
    const id = `${b.prim}#${b.index}`;
    const placement = placements.get(b.prim) ?? { reason: UNREADABLE };
    if ("reason" in placement) {
      skipped.push({ id, reason: placement.reason });
      continue;
    }
    const still = placement.matrix.every((v, k) => v === IDENTITY[k]);
    inputs.push({
      id,
      form: still ? b.form : rigidForm(b.form, placement.matrix),
    });
  }
  const tiles = inputs.length > 0 ? tileBreps(inputs, options) : undefined;
  const all = [...skipped, ...(tiles?.skipped ?? [])];
  return {
    read,
    tiles: tiles && { ...tiles, skipped: all },
    skipped: all,
  };
}
