// Float64 geometry for CS-1333's glyph spike: quadratic pieces, the exact
// winding number and Euclidean distance, and an outline's orientation.
// The reference (reference.ts) and the distance-field generator (msdf.ts)
// both read these. Throwaway code under spikes/.

import type { Edge, Vec2 } from "./font.ts";

/** A quadratic Bézier's three points; a line has its control at the midpoint. */
export type Quad = readonly [Vec2, Vec2, Vec2];

export function quadOf(e: Edge): Quad {
  const c: Vec2 = e.c ?? [(e.p0[0] + e.p1[0]) / 2, (e.p0[1] + e.p1[1]) / 2];
  return [e.p0, c, e.p1];
}

export function pointAt(q: Quad, t: number): Vec2 {
  const r = 1 - t;
  return [
    r * r * q[0][0] + 2 * r * t * q[1][0] + t * t * q[2][0],
    r * r * q[0][1] + 2 * r * t * q[1][1] + t * t * q[2][1],
  ];
}

/** The derivative at t (not normalized). */
export function tangentAt(q: Quad, t: number): Vec2 {
  const x = 2 * ((1 - t) * (q[1][0] - q[0][0]) + t * (q[2][0] - q[1][0]));
  const y = 2 * ((1 - t) * (q[1][1] - q[0][1]) + t * (q[2][1] - q[1][1]));
  if (x === 0 && y === 0) {
    // A degenerate end (control on an end point): the chord's direction.
    return [q[2][0] - q[0][0], q[2][1] - q[0][1]];
  }
  return [x, y];
}

/**
 * Splits a quadratic where its coordinate `axis` (0 x, 1 y) turns, so each
 * part is monotone in it.
 */
export function monotoneParts(q: Quad, axis: 0 | 1): Quad[] {
  const a = q[0][axis] - 2 * q[1][axis] + q[2][axis];
  if (a !== 0) {
    const t = (q[0][axis] - q[1][axis]) / a;
    if (t > 1e-9 && t < 1 - 1e-9) {
      const m = pointAt(q, t);
      const c0: Vec2 = [
        q[0][0] + t * (q[1][0] - q[0][0]),
        q[0][1] + t * (q[1][1] - q[0][1]),
      ];
      const c1: Vec2 = [
        q[1][0] + t * (q[2][0] - q[1][0]),
        q[1][1] + t * (q[2][1] - q[1][1]),
      ];
      // The split point is the extremum: pin its coordinate to the control's
      // so both halves stay exactly monotone.
      const mm: Vec2 = axis === 0 ? [c0[0], m[1]] : [m[0], c0[1]];
      const c0m: Vec2 = axis === 0 ? [mm[0], c0[1]] : [c0[0], mm[1]];
      const c1m: Vec2 = axis === 0 ? [mm[0], c1[1]] : [c1[0], mm[1]];
      return [
        [q[0], c0m, mm],
        [mm, c1m, q[2]],
      ];
    }
  }
  return [q];
}

/** The quadratics of a glyph's outline, monotone in y. */
export function monotoneInY(
  contours: readonly (readonly Edge[])[],
): { q: Quad; sign: 1 | -1 }[] {
  const out: { q: Quad; sign: 1 | -1 }[] = [];
  for (const contour of contours) {
    for (const e of contour) {
      for (const p of monotoneParts(quadOf(e), 1)) {
        if (p[0][1] <= p[2][1]) {
          out.push({ q: p, sign: 1 });
        } else {
          out.push({ q: [p[2], p[1], p[0]], sign: -1 });
        }
      }
    }
  }
  return out;
}

/** The nonzero winding number at p, by a ray along +x (half-open in y). */
export function windingAt(
  pieces: readonly { q: Quad; sign: 1 | -1 }[],
  p: Vec2,
): number {
  let winding = 0;
  for (const { q, sign } of pieces) {
    const y0 = q[0][1] - p[1];
    const y1 = q[1][1] - p[1];
    const y2 = q[2][1] - p[1];
    if (!(y0 <= 0 && y2 > 0)) {
      continue;
    }
    const t = monotoneRoot(y0, y1, y2);
    const x = pointAt(q, t)[0] - p[0];
    if (x > 0) {
      winding += sign;
    }
  }
  return winding;
}

/** The t in [0, 1] where a monotone quadratic's coordinate (y0 ≤ y1 ≤ y2, relative) is 0. */
export function monotoneRoot(y0: number, y1: number, y2: number): number {
  const a = y0 - 2 * y1 + y2;
  const b = y0 - y1;
  if (Math.abs(a) < 1e-14 * (Math.abs(y0) + Math.abs(y2) + 1e-300)) {
    // Linear: y(t) = y0 + (y2 - y0) t.
    return y2 === y0 ? 0 : clamp01(-y0 / (y2 - y0));
  }
  const d = Math.sqrt(Math.max(b * b - a * y0, 0));
  const q = b + (b < 0 ? -d : d);
  const t1 = q / a;
  const t2 = q !== 0 ? y0 / q : 0;
  const e1 = Math.abs(t1 - clamp01(t1));
  const e2 = Math.abs(t2 - clamp01(t2));
  return clamp01(e1 <= e2 ? t1 : t2);
}

export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** The closest point on a quadratic to p: its parameter and squared distance. */
export function closest(q: Quad, p: Vec2): { t: number; d2: number } {
  const [A, B, C] = q;
  const ax = B[0] - A[0];
  const ay = B[1] - A[1];
  const bx = A[0] - 2 * B[0] + C[0];
  const by = A[1] - 2 * B[1] + C[1];
  const dx = A[0] - p[0];
  const dy = A[1] - p[1];
  const bb = bx * bx + by * by;
  const span = (C[0] - A[0]) ** 2 + (C[1] - A[1]) ** 2;
  const d2At = (t: number): number => {
    const x = dx + (2 * ax + bx * t) * t;
    const y = dy + (2 * ay + by * t) * t;
    return x * x + y * y;
  };
  let best = { t: 0, d2: d2At(0) };
  const consider = (t: number): void => {
    const u = clamp01(t);
    const d2 = d2At(u);
    if (d2 < best.d2) {
      best = { t: u, d2 };
    }
  };
  consider(1);
  if (bb <= 1e-24 * Math.max(span, 1e-300)) {
    // A line: the projection on the chord.
    const ex = C[0] - A[0];
    const ey = C[1] - A[1];
    consider(span > 0 ? -(dx * ex + dy * ey) / span : 0);
    return best;
  }
  // With f(t) = d + 2a·t + b·t², half the derivative of |f|² is
  // f(t)·(a + b·t) = |b|² t³ + 3(a·b) t² + (2|a|² + d·b) t + d·a.
  // Divided by |b|² it is the monic cubic t³ + c2 t² + c1 t + c0.
  const c2 = (3 * (ax * bx + ay * by)) / bb;
  const c1 = (2 * (ax * ax + ay * ay) + (dx * bx + dy * by)) / bb;
  const c0 = (dx * ax + dy * ay) / bb;
  // The shift t = s - c2/3 removes the square term: s³ + P s + Q = 0.
  const shift = c2 / 3;
  const P = c1 - c2 * shift;
  const Q = c0 - c1 * shift + 2 * shift * shift * shift;
  const disc = (Q / 2) ** 2 + (P / 3) ** 3;
  if (disc >= 0) {
    // One real root (Cardano).
    const w = Math.sqrt(disc);
    consider(Math.cbrt(-Q / 2 + w) + Math.cbrt(-Q / 2 - w) - shift);
  } else {
    // Three real roots (the trigonometric form); P < 0 here.
    const r = 2 * Math.sqrt(-P / 3);
    const cosArg = Math.max(-1, Math.min(1, (3 * Q) / (P * r)));
    const phase = Math.acos(cosArg) / 3;
    for (let k = 0; k < 3; k++) {
      consider(r * Math.cos(phase - (2 * Math.PI * k) / 3) - shift);
    }
  }
  // Newton steps on g(t) = f(t)·(a + b·t) polish the winning root in float64.
  // `consider` clamps the result and keeps it only if it is closer.
  const t = best.t;
  if (t > 0 && t < 1) {
    let u = t;
    for (let i = 0; i < 2; i++) {
      const fx = dx + (2 * ax + bx * u) * u;
      const fy = dy + (2 * ay + by * u) * u;
      const vx = ax + bx * u;
      const vy = ay + by * u;
      const dg = 2 * (vx * vx + vy * vy) + fx * bx + fy * by;
      if (!(dg > 0)) {
        break;
      }
      u -= (fx * vx + fy * vy) / dg;
    }
    consider(u);
  }
  return best;
}

/** The signed area of an outline (positive counterclockwise, y up). */
export function signedArea(contours: readonly (readonly Edge[])[]): number {
  let area = 0;
  for (const contour of contours) {
    for (const e of contour) {
      area += (e.p0[0] * e.p1[1] - e.p1[0] * e.p0[1]) / 2;
      if (e.c) {
        const cx = e.c[0] - e.p0[0];
        const cy = e.c[1] - e.p0[1];
        const ex = e.p1[0] - e.p0[0];
        const ey = e.p1[1] - e.p0[1];
        area += (cx * ey - cy * ex) / 3;
      }
    }
  }
  return area;
}

/** The exact unsigned distance from p to the outline (all its quadratics). */
export function distanceTo(
  quads: readonly Quad[],
  p: Vec2,
  limit = Infinity,
): number {
  let best = limit * limit;
  for (const q of quads) {
    // A quick reject by the control polygon's box.
    const x0 = Math.min(q[0][0], q[1][0], q[2][0]);
    const x1 = Math.max(q[0][0], q[1][0], q[2][0]);
    const y0 = Math.min(q[0][1], q[1][1], q[2][1]);
    const y1 = Math.max(q[0][1], q[1][1], q[2][1]);
    const bx = Math.max(x0 - p[0], 0, p[0] - x1);
    const by = Math.max(y0 - p[1], 0, p[1] - y1);
    if (bx * bx + by * by >= best) {
      continue;
    }
    const d2 = closest(q, p).d2;
    if (d2 < best) {
      best = d2;
    }
  }
  return Math.sqrt(best);
}

/** Samples along an edge when looking for where it leaves the boundary. */
const BOUNDARY_SAMPLES = 64;
/** How far either side of an edge its two sides are tested, em. */
const SIDE_STEP = 1e-9;

/** Splits a quadratic at t: the part from `a` to `b`. */
export function subQuad(q: Quad, a: number, b: number): Quad {
  const p0 = pointAt(q, a);
  const p2 = pointAt(q, b);
  // The control of the part: the tangents at its ends meet there.
  const ta = tangentAt(q, a);
  const s = (b - a) / 2;
  const c: Vec2 = [p0[0] + ta[0] * s, p0[1] + ta[1] * s];
  return [p0, c, p2];
}

/**
 * A glyph's outline without its interior pieces: where contours overlap
 * (a static face cut from a variable one often keeps them), the pieces
 * with the inside on both sides are removed, so the outline is the union's
 * boundary and every point's winding is 0 or ±1. Each kept piece keeps its
 * direction; a piece after a removed one is marked `cut` (a corner for the
 * field's coloring). A glyph without overlaps comes back unchanged.
 */
export function removeOverlaps(glyph: {
  readonly contours: readonly (readonly Edge[])[];
}): Edge[][] {
  const pieces = monotoneInY(glyph.contours);
  const inside = (p: Vec2): boolean => windingAt(pieces, p) !== 0;
  const all = glyph.contours.flatMap((c) => c.map(quadOf));
  const onBoundary = (q: Quad, t: number, index: number): boolean => {
    const p = pointAt(q, t);
    const d = tangentAt(q, t);
    const l = Math.hypot(d[0], d[1]) || 1;
    const n: Vec2 = [(-d[1] / l) * SIDE_STEP, (d[0] / l) * SIDE_STEP];
    if (
      inside([p[0] + n[0], p[1] + n[1]]) === inside([p[0] - n[0], p[1] - n[1]])
    ) {
      return false;
    }
    // Edges that run on top of each other the same way (a serif's edge along
    // its stem's): the first keeps the piece, the others drop it.
    for (let j = 0; j < index; j++) {
      const other = all[j]!;
      const c = closest(other, p);
      if (c.d2 < SIDE_STEP * SIDE_STEP) {
        const od = tangentAt(other, c.t);
        if (od[0] * d[0] + od[1] * d[1] > 0) {
          return false;
        }
      }
    }
    return true;
  };
  const out: Edge[][] = [];
  let index = 0;
  for (const contour of glyph.contours) {
    const kept: Edge[] = [];
    let cut = false;
    for (const e of contour) {
      const q = quadOf(e);
      const self = index++;
      const samples = Array.from({ length: BOUNDARY_SAMPLES }, (_, k) =>
        onBoundary(q, (k + 0.5) / BOUNDARY_SAMPLES, self),
      );
      if (samples.every(Boolean)) {
        kept.push(cut ? { ...e, cut: true } : e);
        cut = false;
        continue;
      }
      // Where the samples change, bisect for the crossing's t.
      const edges: number[] = [0];
      for (let k = 1; k < BOUNDARY_SAMPLES; k++) {
        if (samples[k] !== samples[k - 1]) {
          let lo = (k - 0.5) / BOUNDARY_SAMPLES;
          let hi = (k + 0.5) / BOUNDARY_SAMPLES;
          for (let i = 0; i < 40; i++) {
            const mid = (lo + hi) / 2;
            if (onBoundary(q, mid, self) === samples[k - 1]) {
              lo = mid;
            } else {
              hi = mid;
            }
          }
          edges.push((lo + hi) / 2);
        }
      }
      edges.push(1);
      let state = samples[0]!;
      for (let i = 0; i + 1 < edges.length; i++) {
        const [a, b] = [edges[i]!, edges[i + 1]!];
        if (state && b > a) {
          const part = subQuad(q, a, b);
          kept.push({
            p0: part[0],
            c: part[1],
            p1: part[2],
            cut: cut || a > 0 ? true : undefined,
          });
          cut = false;
        }
        if (!state) {
          cut = true;
        }
        state = !state;
      }
    }
    if (kept.length > 0) {
      if (cut) {
        kept[0] = { ...kept[0]!, cut: true };
      }
      out.push(kept);
    }
  }
  return snapEnds(out);
}

/** Ends of kept pieces this close (em) are one point. */
const SNAP = 1e-6;

/**
 * Gives the ends of kept pieces that meet at a cut one coordinate: two
 * edges' bisections find their crossing a hair apart, and a ray at exactly
 * that height would count one piece and not the other.
 */
function snapEnds(contours: Edge[][]): Edge[][] {
  const points: Vec2[] = [];
  const snap = (p: Vec2): Vec2 => {
    for (const q of points) {
      if (Math.abs(q[0] - p[0]) <= SNAP && Math.abs(q[1] - p[1]) <= SNAP) {
        return q;
      }
    }
    points.push(p);
    return p;
  };
  // Original vertices first, so a cut snaps onto the font's own point.
  for (const c of contours) {
    for (const e of c) {
      if (!e.cut) {
        snap(e.p0);
      }
    }
  }
  return contours.map((c) =>
    c.map((e) => ({ ...e, p0: snap(e.p0), p1: snap(e.p1) })),
  );
}
