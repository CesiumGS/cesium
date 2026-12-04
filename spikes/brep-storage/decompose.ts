// NURBS to rational Bézier in one pass per row (Piegl and Tiller, "The NURBS
// Book", 2nd ed., A5.6 DecomposeCurve), for the NURBS arm of CS-576's
// storage comparison. The engine's `nurbsSurfaceToPatches` inserts one knot
// at a time into growing arrays (exact, but it reallocates per insertion);
// this does the same knot insertions in place per segment, so a client that
// splits NURBS on load isn't judged by the slower of two exact methods. The
// results agree with the engine's to rounding (test/brepStorageSpike.test.ts).
// Spike code; not part of any package.
import type {
  NurbsCurve,
  NurbsSurface,
} from "../../packages/core/src/brep/index.ts";

/** Clamped, non-decreasing knots sized to the count; throws otherwise. */
function checkKnots(
  what: string,
  degree: number,
  knots: Float64Array,
  count: number,
): void {
  if (!Number.isInteger(degree) || degree < 1 || degree > 7) {
    throw new Error(`${what}: degree ${degree} is not 1 to 7`);
  }
  if (count < degree + 1 || knots.length !== count + degree + 1) {
    throw new Error(`${what}: the knots don't fit the points`);
  }
  for (let i = 1; i < knots.length; i++) {
    if (!(knots[i]! >= knots[i - 1]!)) {
      throw new Error(`${what}: knots decrease or aren't numbers`);
    }
  }
  const u0 = knots[degree]!;
  const u1 = knots[count]!;
  if (!(u1 > u0)) {
    throw new Error(`${what}: empty parameter range`);
  }
  for (let i = 0; i < degree; i++) {
    if (knots[i] !== u0 || knots[count + 1 + i] !== u1) {
      throw new Error(`${what}: knots aren't clamped at the ends`);
    }
  }
}

/** The number of Bézier segments the knots split into: distinct interior values + 1. */
export function spanCount(
  degree: number,
  knots: Float64Array,
  count: number,
): number {
  const u0 = knots[degree]!;
  const u1 = knots[count]!;
  let spans = 1;
  for (let i = degree + 1; i < count; i++) {
    const k = knots[i]!;
    if (k > u0 && k < u1 && k !== knots[i - 1]) {
      spans++;
    }
  }
  return spans;
}

/**
 * Decomposes one curve of homogeneous points (`comps` floats each, read from
 * `src` at `srcFirst` with `srcStride` floats between points) into Bézier
 * segments written to `dst` (`(degree + 1) × comps` floats per segment,
 * consecutive). Returns the segment count; writes each segment's parameter
 * range to `breaks` (segments + 1 values) when given.
 */
function decompose(
  degree: number,
  knots: Float64Array,
  count: number,
  src: Float64Array,
  srcFirst: number,
  srcStride: number,
  comps: number,
  dst: Float64Array,
  dstFirst: number,
  alphas: Float64Array,
  breaks?: number[],
): number {
  const p = degree;
  const m = count + p; // the last knot's index
  const per = (p + 1) * comps;
  let a = p;
  let b = p + 1;
  let nb = 0;
  const at = (seg: number, i: number) => dstFirst + seg * per + i * comps;
  for (let i = 0; i <= p; i++) {
    for (let c = 0; c < comps; c++) {
      dst[at(0, i) + c] = src[srcFirst + i * srcStride + c]!;
    }
  }
  breaks?.push(knots[a]!);
  while (b < m) {
    const i0 = b;
    while (b < m && knots[b + 1] === knots[b]) {
      b++;
    }
    const mult = b - i0 + 1;
    if (b < m && mult > p) {
      throw new Error(
        "decompose: an interior knot's multiplicity is above the degree",
      );
    }
    if (mult < p) {
      const numer = knots[b]! - knots[a]!;
      for (let j = p; j > mult; j--) {
        alphas[j - mult - 1] = numer / (knots[a + j]! - knots[a]!);
      }
      const r = p - mult;
      for (let j = 1; j <= r; j++) {
        const save = r - j;
        const s = mult + j;
        for (let k = p; k >= s; k--) {
          const alpha = alphas[k - s]!;
          const q = at(nb, k);
          const q1 = at(nb, k - 1);
          for (let c = 0; c < comps; c++) {
            dst[q + c] = alpha * dst[q + c]! + (1 - alpha) * dst[q1 + c]!;
          }
        }
        if (b < m) {
          const to = at(nb + 1, save);
          const from = at(nb, p);
          for (let c = 0; c < comps; c++) {
            dst[to + c] = dst[from + c]!;
          }
        }
      }
    }
    nb++;
    if (b < m) {
      breaks?.push(knots[b]!);
      for (let i = p - mult; i <= p; i++) {
        const to = at(nb, i);
        const from = srcFirst + (b - p + i) * srcStride;
        for (let c = 0; c < comps; c++) {
          dst[to + c] = src[from + c]!;
        }
      }
      a = b;
      b++;
    }
  }
  breaks?.push(knots[m - p]!);
  return nb;
}

/** Homogeneous points (x·w, …, w) from coordinates and optional weights. */
function homogeneous(
  coords: Float64Array,
  weights: Float64Array | undefined,
  count: number,
  dimension: number,
): Float64Array {
  const comps = dimension + 1;
  const out = new Float64Array(count * comps);
  for (let i = 0; i < count; i++) {
    const w = weights ? weights[i]! : 1;
    if (!(w > 0)) {
      throw new Error(`NURBS: weight ${i} is not positive`);
    }
    for (let c = 0; c < dimension; c++) {
      out[i * comps + c] = coords[i * dimension + c]! * w;
    }
    out[i * comps + dimension] = w;
  }
  return out;
}

/**
 * The surface as rational Bézier patches, as `nurbsSurfaceToPatches` gives
 * them (patches u fastest; 4 domain values and (degreeU + 1)(degreeV + 1)
 * homogeneous points per patch, u fastest), by decomposing each row along u
 * and then each column along v.
 */
export function decomposeSurface(surface: NurbsSurface): {
  degreeU: number;
  degreeV: number;
  domains: Float64Array;
  points: Float64Array;
} {
  const { degreeU: pu, degreeV: pv, countU, countV } = surface;
  checkKnots("decomposeSurface u", pu, surface.knotsU, countU);
  checkKnots("decomposeSurface v", pv, surface.knotsV, countV);
  if (surface.points.length !== countU * countV * 3) {
    throw new Error("decomposeSurface: the points don't fit the counts");
  }
  if (surface.weights && surface.weights.length !== countU * countV) {
    throw new Error("decomposeSurface: the weights don't fit the counts");
  }
  const grid = homogeneous(surface.points, surface.weights, countU * countV, 3);
  const spansU = spanCount(pu, surface.knotsU, countU);
  const spansV = spanCount(pv, surface.knotsV, countV);
  const alphas = new Float64Array(8);

  // Along u: each of the countV rows becomes spansU segments of pu + 1 points.
  const rowWidth = spansU * (pu + 1);
  const rows = new Float64Array(countV * rowWidth * 4);
  const breaksU: number[] = [];
  for (let j = 0; j < countV; j++) {
    decompose(
      pu,
      surface.knotsU,
      countU,
      grid,
      j * countU * 4,
      4,
      4,
      rows,
      j * rowWidth * 4,
      alphas,
      j === 0 ? breaksU : undefined,
    );
  }

  // Along v: each column of the rows (rowWidth of them, countV points each).
  const columnLength = spansV * (pv + 1);
  const columns = new Float64Array(rowWidth * columnLength * 4);
  const breaksV: number[] = [];
  for (let i = 0; i < rowWidth; i++) {
    decompose(
      pv,
      surface.knotsV,
      countV,
      rows,
      i * 4,
      rowWidth * 4,
      4,
      columns,
      i * columnLength * 4,
      alphas,
      i === 0 ? breaksV : undefined,
    );
  }

  const perPatch = (pu + 1) * (pv + 1);
  const domains = new Float64Array(spansU * spansV * 4);
  const points = new Float64Array(spansU * spansV * perPatch * 4);
  for (let bj = 0; bj < spansV; bj++) {
    for (let bi = 0; bi < spansU; bi++) {
      const patch = bj * spansU + bi;
      domains[patch * 4] = breaksU[bi]!;
      domains[patch * 4 + 1] = breaksU[bi + 1]!;
      domains[patch * 4 + 2] = breaksV[bj]!;
      domains[patch * 4 + 3] = breaksV[bj + 1]!;
      for (let j = 0; j <= pv; j++) {
        for (let i = 0; i <= pu; i++) {
          const column = bi * (pu + 1) + i;
          const from = (column * columnLength + bj * (pv + 1) + j) * 4;
          const to = (patch * perPatch + j * (pu + 1) + i) * 4;
          points[to] = columns[from]!;
          points[to + 1] = columns[from + 1]!;
          points[to + 2] = columns[from + 2]!;
          points[to + 3] = columns[from + 3]!;
        }
      }
    }
  }
  return { degreeU: pu, degreeV: pv, domains, points };
}

/** The curve as rational Bézier segments, as `nurbsCurveToSegments` gives them (degree 1 to 3). */
export function decomposeCurve(curve: NurbsCurve): {
  degree: number;
  domains: Float64Array;
  points: Float64Array;
} {
  const { degree, count, dimension } = curve;
  if (degree > 3) {
    throw new Error(`decomposeCurve: degree ${degree} is not 1 to 3`);
  }
  checkKnots("decomposeCurve", degree, curve.knots, count);
  if (curve.points.length !== count * dimension) {
    throw new Error("decomposeCurve: the points don't fit the count");
  }
  if (curve.weights && curve.weights.length !== count) {
    throw new Error("decomposeCurve: the weights don't fit the count");
  }
  const comps = dimension + 1;
  const src = homogeneous(curve.points, curve.weights, count, dimension);
  const spans = spanCount(degree, curve.knots, count);
  const points = new Float64Array(spans * (degree + 1) * comps);
  const breaks: number[] = [];
  decompose(
    degree,
    curve.knots,
    count,
    src,
    0,
    comps,
    comps,
    points,
    0,
    new Float64Array(8),
    breaks,
  );
  const domains = new Float64Array(spans * 2);
  for (let s = 0; s < spans; s++) {
    domains[s * 2] = breaks[s]!;
    domains[s * 2 + 1] = breaks[s + 1]!;
  }
  return { degree, domains, points };
}
