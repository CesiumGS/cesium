// CS-1794: do the three ways produce the same tiles? Each way's decoded tile
// against the reader's read in place: the origin, each layer's features and
// property values, and each primitive's geometry and feature IDs.
//
// Geometry is compared as what a viewer draws: for points, each vertex; for
// lines and triangles, each index's vertex in order (position and feature
// ID), so an unwelded mesh (2.0's parse, for triangles without normals)
// equals the indexed one it came from. Triangles from another triangulation
// (the TypeScript decoder's earcut 3.0.2 against the reader's earcut crate)
// can differ: where the vertices and feature IDs agree, the primitive counts
// as retriangulated rather than different, and how far its triangles differ
// (count and area per feature) is reported beside it.
import {
  MODE_POINTS,
  MODE_TRIANGLES,
  stringAt,
  type DecodedPrimitive,
  type DecodedTile,
} from "./decoded.ts";

export interface Comparison {
  /** Everything compared agrees. */
  same: boolean;
  /** The first differences, in words. */
  differences: string[];
  differenceCount: number;
  /**
   * Primitives whose triangles differ but whose vertices and feature IDs
   * agree: another triangulation of the same polygons. Not a difference;
   * the three fields after it say how far the triangles differ.
   */
  retriangulated: number;
  /** In those, the largest difference in one feature's triangle count. */
  triangleCountDifference: number;
  /** In those, the largest relative difference in one feature's area. */
  areaDifference: number;
  /** In those, features whose area differs by more than a millionth. */
  featuresWithAreaDifference: number;
  /** Primitives the other way doesn't have, by mode. */
  missing: Record<string, number>;
}

export interface CompareOptions {
  /** Compare layer and column names (2.0's parse keeps neither). */
  names?: boolean;
  /** Primitives the other way leaves out, by the reference's index. */
  skip?: (reference: DecodedPrimitive, index: number) => boolean;
}

/** Relative area difference past which a retriangulated feature is counted. */
const AREA_TOLERANCE = 1e-6;

const MODE_NAMES: Record<number, string> = {
  0: "points",
  1: "lines",
  4: "triangles",
};

/** `other` against `reference`, the decoded tile read in place. */
export function compareTiles(
  reference: DecodedTile,
  other: DecodedTile,
  options: CompareOptions = {},
): Comparison {
  const out: Comparison = {
    same: true,
    differences: [],
    differenceCount: 0,
    retriangulated: 0,
    triangleCountDifference: 0,
    areaDifference: 0,
    featuresWithAreaDifference: 0,
    missing: {},
  };
  const differ = (what: string) => {
    out.same = false;
    out.differenceCount++;
    if (out.differences.length < 12) {
      out.differences.push(what);
    }
  };
  for (let c = 0; c < 3; c++) {
    if (!Object.is(reference.origin[c], other.origin[c])) {
      differ(`origin ${c}: ${reference.origin[c]} against ${other.origin[c]}`);
    }
  }
  if (reference.layers.length !== other.layers.length) {
    differ(`${reference.layers.length} layers against ${other.layers.length}`);
  }
  const text = new TextDecoder();
  reference.layers.forEach((a, l) => {
    const b = other.layers[l];
    if (!b) {
      return;
    }
    if (options.names !== false && a.name !== b.name) {
      differ(`layer ${l}'s name`);
    }
    if (a.featureCount !== b.featureCount) {
      differ(
        `layer ${l}: ${a.featureCount} features against ${b.featureCount}`,
      );
    }
    if (a.columns.length !== b.columns.length) {
      differ(
        `layer ${l}: ${a.columns.length} columns against ${b.columns.length}`,
      );
    }
    a.columns.forEach((ca, k) => {
      const cb = b.columns[k];
      if (!cb) {
        return;
      }
      if (options.names !== false && ca.name !== cb.name) {
        differ(`layer ${l} column ${k}'s name`);
      }
      if (a.featureCount > 0 && ca.kind !== cb.kind) {
        differ(`layer ${l} column ${k}: ${ca.kind} against ${cb.kind}`);
        return;
      }
      for (let f = 0; f < a.featureCount; f++) {
        if (ca.kind === "f64" && cb.kind === "f64") {
          if (!Object.is(ca.values[f], cb.values[f])) {
            differ(
              `layer ${l} column ${k} feature ${f}: ${ca.values[f]} against ${cb.values[f]}`,
            );
          }
        } else if (ca.kind === "string" && cb.kind === "string") {
          const va = stringAt(ca, f, text);
          const vb = stringAt(cb, f, text);
          if (va !== vb) {
            differ(`layer ${l} column ${k} feature ${f}: strings differ`);
          }
        }
      }
    });
  });
  let o = 0;
  reference.primitives.forEach((pa, p) => {
    if (options.skip?.(pa, p)) {
      const name = MODE_NAMES[pa.mode] ?? String(pa.mode);
      out.missing[name] = (out.missing[name] ?? 0) + 1;
      return;
    }
    const pb = other.primitives[o++];
    if (!pb) {
      differ(`primitive ${p} missing`);
      return;
    }
    if (pa.mode !== pb.mode || pa.layer !== pb.layer) {
      differ(
        `primitive ${p}: mode ${pa.mode} layer ${pa.layer} against mode ${pb.mode} layer ${pb.layer}`,
      );
      return;
    }
    comparePrimitive(pa, pb, p, differ, out);
  });
  if (o < other.primitives.length) {
    differ(`${other.primitives.length - o} more primitives`);
  }
  return out;
}

/** Each index's vertex (xyz and feature ID) in order; each vertex for points. */
function corners(p: DecodedPrimitive): { xyz: Float32Array; ids: Uint32Array } {
  if (p.mode === MODE_POINTS) {
    return { xyz: p.positions, ids: p.featureIds };
  }
  const n = p.indices.length;
  const xyz = new Float32Array(n * 3);
  const ids = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const v = p.indices[i]!;
    xyz[i * 3] = p.positions[v * 3]!;
    xyz[i * 3 + 1] = p.positions[v * 3 + 1]!;
    xyz[i * 3 + 2] = p.positions[v * 3 + 2]!;
    ids[i] = p.featureIds[v]!;
  }
  return { xyz, ids };
}

function sameArrays(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) {
    return -2;
  }
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) {
      return i;
    }
  }
  return -1;
}

/** Per feature: triangles and their summed area (float64 over the float32 positions). */
function perFeature(c: {
  xyz: Float32Array;
  ids: Uint32Array;
}): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>();
  for (let t = 0; t + 2 < c.ids.length; t += 3) {
    const x = c.xyz;
    const ux = x[t * 3 + 3]! - x[t * 3]!;
    const uy = x[t * 3 + 4]! - x[t * 3 + 1]!;
    const vx = x[t * 3 + 6]! - x[t * 3]!;
    const vy = x[t * 3 + 7]! - x[t * 3 + 1]!;
    const area = Math.abs(ux * vy - uy * vx) / 2;
    const entry = out.get(c.ids[t]!) ?? [0, 0];
    entry[0]++;
    entry[1] += area;
    out.set(c.ids[t]!, entry);
  }
  return out;
}

function comparePrimitive(
  a: DecodedPrimitive,
  b: DecodedPrimitive,
  p: number,
  differ: (what: string) => void,
  out: Comparison,
): void {
  const ca = corners(a);
  const cb = corners(b);
  const xyz = sameArrays(ca.xyz, cb.xyz);
  const ids = sameArrays(ca.ids, cb.ids);
  if (xyz === -1 && ids === -1) {
    return;
  }
  if (a.mode !== MODE_TRIANGLES) {
    differ(
      `primitive ${p} (${MODE_NAMES[a.mode]}): ${xyz !== -1 ? `positions at ${xyz}` : `feature IDs at ${ids}`}`,
    );
    return;
  }
  // Another triangulation: the vertices and feature IDs must still agree
  // (both indexed). How far the triangles differ is reported, not failed.
  if (
    a.positions.length === b.positions.length &&
    sameArrays(a.positions, b.positions) === -1 &&
    sameArrays(a.featureIds, b.featureIds) === -1
  ) {
    const fa = perFeature(ca);
    const fb = perFeature(cb);
    out.retriangulated++;
    for (const feature of new Set([...fa.keys(), ...fb.keys()])) {
      const [countA, areaA] = fa.get(feature) ?? [0, 0];
      const [countB, areaB] = fb.get(feature) ?? [0, 0];
      const relative =
        areaA === areaB
          ? 0
          : Math.abs(areaB - areaA) /
            Math.max(Math.abs(areaA), Math.abs(areaB));
      out.triangleCountDifference = Math.max(
        out.triangleCountDifference,
        Math.abs(countB - countA),
      );
      out.areaDifference = Math.max(out.areaDifference, relative);
      if (relative > AREA_TOLERANCE) {
        out.featuresWithAreaDifference++;
      }
    }
    return;
  }
  differ(
    `primitive ${p} (triangles): ${xyz !== -1 ? `positions at corner ${xyz}` : `feature IDs at corner ${ids}`}`,
  );
}
