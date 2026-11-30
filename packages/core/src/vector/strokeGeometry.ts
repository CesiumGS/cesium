// The stroke kernel's geometry on the CPU (strokes.slang): the CPU twin the
// tests check, which the shader mirrors line for line. Docs:
// docs/design/vector-drawing.md, section 4.2; CS-261, V2.
//
// Everything is in pixels on the screen, y up. A segment A to B draws as
// pieces, from a fixed layout of 24 vertices:
//
// - the body (6 vertices, two triangles): the segment's quad, cut at each
//   joined end where it meets its neighbor. On the inner side of a turn the
//   cut reaches (w / 2)·tan(θ / 2) along the segment (θ: the turn, 0 on a
//   straight line), clamped to the segment's length; on the outer side the
//   body ends square, at the vertex;
// - the fan (18 vertices, six triangles about the vertex), the join's wedge
//   on the outer side: a bevel, a miter (a bevel again beyond the miter
//   limit) or an arc; or, in a cap entry, a round cap's half disc.
//
// A square cap lengthens the body by w / 2; a butt cap leaves it. A vertex
// the source cut (a tile's edge) has neither cap nor join.
//
// Each corner carries two distances (px) to the shape's own outer edges:
// `dl` and `dr`. A pixel's coverage is clamp(min(dl, dr) + 0.5, 0, 1),
// times the fade for a width under one pixel. Pieces share cut edges that
// carry no distance, so no seam shows; the pieces of one stroke then
// overlap, and a draw takes the largest coverage per pixel (`max`).

export type Vec2 = readonly [number, number];

export type JoinKind = "miter" | "bevel" | "round";
export type CapKind = "butt" | "square" | "round";

/** Triangles in a fan, and so its arc steps. */
export const FAN_STEPS = 6;
/** Vertices an entry draws: a body, a fill at each end of it and a fan. */
export const ENTRY_VERTICES = 6 + 3 + 3 + FAN_STEPS * 3;
/** The pixels the geometry reaches past the true edge, for the antialiased fringe. */
export const FRINGE = 1;
/** The widest a width under a pixel is drawn (px); narrower fades. */
export const MIN_WIDTH = 1;

/** The most a ground width is fixed to a pixel (`effectiveWidth`). */
export function effectiveWidth(widthPx: number): {
  width: number;
  fade: number;
} {
  const w = Math.max(widthPx, 0);
  return w >= MIN_WIDTH
    ? { width: w, fade: 1 }
    : { width: MIN_WIDTH, fade: w / MIN_WIDTH };
}

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
const length = (a: Vec2) => Math.hypot(a[0], a[1]);
const normalize = (a: Vec2): Vec2 => {
  const l = length(a);
  return l > 0 ? [a[0] / l, a[1] / l] : [1, 0];
};
const left = (d: Vec2): Vec2 => [-d[1], d[0]];

/** How far the inner cut reaches along a segment: (w / 2)·tan(θ / 2), θ the turn in radians. */
export function innerReach(halfWidth: number, turn: number): number {
  return halfWidth * Math.tan(Math.min(Math.abs(turn), Math.PI - 1e-4) / 2);
}

/** The turn (0 straight, toward π at a hairpin) between two directions. */
export function turnBetween(d0: Vec2, d1: Vec2): number {
  return Math.atan2(Math.abs(cross(d0, d1)), dot(d0, d1));
}

/**
 * The join drawn at a turn: a miter is a bevel when its length over the
 * width, 1 / cos(θ / 2), is beyond the limit (as SVG's, 1 / sin of half the
 * interior angle).
 */
export function joinDrawn(
  join: JoinKind,
  turn: number,
  miterLimit: number,
): JoinKind {
  if (join !== "miter") {
    return join;
  }
  return 1 / Math.cos(Math.min(turn, Math.PI - 1e-4) / 2) > miterLimit
    ? "bevel"
    : "miter";
}

/** A vertex of the stroke: where, how wide (half, px), and what it joins to. */
export interface StrokeEnd {
  readonly at: Vec2;
  /** Half the width, px (already at least half a pixel). */
  readonly half: number;
}

export interface SegmentInput {
  readonly a: StrokeEnd;
  readonly b: StrokeEnd;
  /** The vertex before A, where the line continues there (a joined start). */
  readonly prev?: Vec2;
  /** The vertex after B, where the line continues there (a joined end). */
  readonly next?: Vec2;
  /** A is the line's start and the source didn't cut it there: a cap draws. */
  readonly capStart: boolean;
  readonly capEnd: boolean;
  readonly join: JoinKind;
  readonly cap: CapKind;
  readonly miterLimit: number;
}

/** One corner of a piece: its place and its distances to the outer edges. */
export interface Corner {
  readonly at: Vec2;
  readonly dl: number;
  readonly dr: number;
}

/** A triangle of corners. */
export type Triangle = readonly [Corner, Corner, Corner];

export interface SegmentPieces {
  /** The body's quad as AL, AR, BL, BR, and its two triangles. */
  readonly bodyCorners: readonly [Corner, Corner, Corner, Corner];
  readonly body: readonly [Triangle, Triangle];
  /** The fills at A and at B: the cut's triangle to the vertex (no area where there is no cut). */
  readonly fills: readonly [Triangle, Triangle];
  /** The join's fan at B (its outline path, then its triangles), or none. */
  readonly joinFan: readonly Triangle[];
  /** The kind of join drawn at B (after the miter limit), or none. */
  readonly joinKind?: JoinKind;
  /** The cap entries' fans (round caps at A and at B). */
  readonly capFans: readonly Triangle[];
  /** The inner cut's reach used at A and at B, px (0 where there is no join). */
  readonly reachA: number;
  readonly reachB: number;
}

const FAR = 1e4;

/** The body's corner for an end: `side` +1 left of the direction, -1 right. */
function bodyEnd(
  v: Vec2,
  half: number,
  d: Vec2,
  other: Vec2 | undefined,
  reach: number,
  atStart: boolean,
  squareCap: boolean,
): { left: Vec2; right: Vec2; leftInner?: boolean } {
  const n = left(d);
  const wide = half + FRINGE;
  // No neighbor: square end, lengthened by half the width for a square cap.
  if (!other) {
    const shift = squareCap ? half + FRINGE : 0;
    const out = atStart ? mul(d, -shift) : mul(d, shift);
    return {
      left: add(add(v, mul(n, wide)), out),
      right: add(add(v, mul(n, -wide)), out),
    };
  }
  // The neighbor's direction decides the turn; this segment's d is along
  // A to B, so at A the incoming direction is prev to A, at B the outgoing
  // is B to next.
  const dOther = atStart ? normalize(sub(v, other)) : normalize(sub(other, v));
  // Which side is inner: the side the line turns toward. At B: the sign of
  // cross(d, next direction); at A: of cross(prev direction, d).
  const s = atStart ? Math.sign(cross(dOther, d)) : Math.sign(cross(d, dOther));
  // s > 0: a left turn, the left side is inner.
  const cutAlong = atStart ? mul(d, reach) : mul(d, -reach);
  const leftInner = s >= 0;
  const inner = (side: number) =>
    add(add(v, mul(n, side * (half + FRINGE))), cutAlong);
  const outer = (side: number) => add(v, mul(n, side * wide));
  return {
    left: leftInner ? inner(1) : outer(1),
    right: leftInner ? outer(-1) : inner(-1),
    leftInner,
  };
}

/**
 * The inner cuts' reach at A and at B (px): (w / 2)·tan(θ / 2) at each
 * joined end. Where the two together are longer than the segment, the
 * body isn't cut at all: its square ends overlap its neighbors', which
 * lie within the stroke, so nothing is lost and the body can't invert.
 */
export function cutReaches(
  d: Vec2,
  segLength: number,
  a: StrokeEnd,
  b: StrokeEnd,
  prev: Vec2 | undefined,
  next: Vec2 | undefined,
): { reachA: number; reachB: number } {
  const reachA = prev
    ? innerReach(a.half, turnBetween(normalize(sub(a.at, prev)), d))
    : 0;
  const reachB = next
    ? innerReach(b.half, turnBetween(d, normalize(sub(next, b.at))))
    : 0;
  return reachA + reachB > segLength
    ? { reachA: 0, reachB: 0 }
    : { reachA, reachB };
}

/** The fan's outline path at a join: seven points from outer corner to outer corner. */
export function joinPath(
  v: Vec2,
  half: number,
  d0: Vec2,
  d1: Vec2,
  kind: JoinKind,
): Vec2[] {
  const s = cross(d0, d1) >= 0 ? 1 : -1;
  // Outer normals: opposite the turn.
  const o0 = mul(left(d0), -s);
  const o1 = mul(left(d1), -s);
  const c0 = add(v, mul(o0, half));
  const c1 = add(v, mul(o1, half));
  const path: Vec2[] = [];
  if (kind === "round") {
    const a0 = Math.atan2(o0[1], o0[0]);
    let a1 = Math.atan2(o1[1], o1[0]);
    // The short way round.
    while (a1 - a0 > Math.PI) {
      a1 -= 2 * Math.PI;
    }
    while (a1 - a0 < -Math.PI) {
      a1 += 2 * Math.PI;
    }
    for (let k = 0; k <= FAN_STEPS; k++) {
      const a = a0 + ((a1 - a0) * k) / FAN_STEPS;
      path.push(add(v, mul([Math.cos(a), Math.sin(a)], half)));
    }
    return path;
  }
  if (kind === "miter") {
    const m = normalize(add(o0, o1));
    const cosHalf = dot(m, o0);
    const tip = add(v, mul(m, half / Math.max(cosHalf, 1e-4)));
    for (let k = 0; k <= FAN_STEPS; k++) {
      const t = k / FAN_STEPS;
      path.push(
        t <= 0.5
          ? add(c0, mul(sub(tip, c0), t * 2))
          : add(tip, mul(sub(c1, tip), t * 2 - 1)),
      );
    }
    return path;
  }
  for (let k = 0; k <= FAN_STEPS; k++) {
    path.push(add(c0, mul(sub(c1, c0), k / FAN_STEPS)));
  }
  return path;
}

/** The outward normal of a path's chord `k` (away from the apex), unit; undefined if it has no length. */
function chordNormal(
  apex: Vec2,
  path: readonly Vec2[],
  k: number,
): Vec2 | undefined {
  if (k < 0 || k + 1 >= path.length) {
    return undefined;
  }
  const q0 = path[k]!;
  const q1 = path[k + 1]!;
  const chord = sub(q1, q0);
  if (length(chord) < 1e-6) {
    return undefined;
  }
  let n = left(normalize(chord));
  if (dot(n, sub(apex, q0)) > 0) {
    n = mul(n, -1);
  }
  return n;
}

/**
 * Path point `k` pushed out by the fringe along the join of its two chords'
 * offset lines, so neighboring triangles of a fan share the point and no
 * gap opens between them.
 */
function pushedPoint(
  apex: Vec2,
  path: readonly Vec2[],
  k: number,
  chordOf: number,
): Vec2 {
  const q = path[k]!;
  const own = chordNormal(apex, path, chordOf);
  const other = chordNormal(apex, path, k === chordOf ? k - 1 : k);
  if (!own) {
    return q;
  }
  const n0 = k === chordOf ? other : own;
  const n1 = k === chordOf ? own : other;
  if (!n0 || !n1) {
    return add(q, mul(own, FRINGE));
  }
  const scale = FRINGE / (1 + dot(n0, n1));
  return add(q, mul(add(n0, n1), scale));
}

/** Fan triangle `k` over a polygonal path: its outer edge pushed out, carrying inside distances. */
function chordTriangle(apex: Vec2, path: readonly Vec2[], k: number): Triangle {
  const q0 = path[k]!;
  const n = chordNormal(apex, path, k);
  if (!n) {
    // Degenerate: a zero-area triangle, which draws nothing.
    const c: Corner = { at: apex, dl: 0, dr: FAR };
    return [c, c, c];
  }
  const h = -dot(n, sub(apex, q0));
  return [
    { at: apex, dl: h, dr: FAR },
    { at: pushedPoint(apex, path, k, k), dl: -FRINGE, dr: FAR },
    { at: pushedPoint(apex, path, k + 1, k), dl: -FRINGE, dr: FAR },
  ];
}

/**
 * A fan about `apex` over `path`: each triangle's outer edge is a chord of
 * the path, pushed out by the fringe, and its corners carry the distance
 * inside that edge (the apex: the distance from the chord; the pushed
 * corners: minus the fringe). A round fan's distances are radial.
 */
function fanTriangles(
  apex: Vec2,
  path: readonly Vec2[],
  radial: number | undefined,
): Triangle[] {
  const out: Triangle[] = [];
  for (let k = 0; k < path.length - 1; k++) {
    const q0 = path[k]!;
    const q1 = path[k + 1]!;
    if (radial !== undefined) {
      // Pushed to the circle's tangent chord plus the fringe: the radius
      // that puts the chord's middle a fringe past the circle.
      const step = Math.acos(
        Math.min(
          1,
          Math.max(-1, dot(normalize(sub(q0, apex)), normalize(sub(q1, apex)))),
        ),
      );
      const grow = (radial + FRINGE) / Math.cos(step / 2);
      const r0 = add(apex, mul(normalize(sub(q0, apex)), grow));
      const r1 = add(apex, mul(normalize(sub(q1, apex)), grow));
      out.push([
        { at: apex, dl: radial, dr: FAR },
        { at: r0, dl: radial - grow, dr: FAR },
        { at: r1, dl: radial - grow, dr: FAR },
      ]);
      continue;
    }
    out.push(chordTriangle(apex, path, k));
  }
  return out;
}

/** The half disc of a round cap at `v`, `out` the direction the line ends toward. */
export function capPath(v: Vec2, half: number, out: Vec2): Vec2[] {
  const nrm = left(out);
  const path: Vec2[] = [];
  for (let k = 0; k <= FAN_STEPS; k++) {
    const a = (Math.PI * k) / FAN_STEPS;
    path.push(
      add(v, add(mul(nrm, half * Math.cos(a)), mul(out, half * Math.sin(a)))),
    );
  }
  return path;
}

/** The pieces a segment draws, as strokes.slang's vertex stage makes them. */
export function segmentPieces(input: SegmentInput): SegmentPieces {
  const { a, b } = input;
  const ab = sub(b.at, a.at);
  const segLength = length(ab);
  const d = normalize(ab);
  const { reachA, reachB } = cutReaches(
    d,
    segLength,
    a,
    b,
    input.prev,
    input.next,
  );
  const startEnd = bodyEnd(
    a.at,
    a.half,
    d,
    input.prev,
    reachA,
    true,
    input.cap === "square" && input.capStart,
  );
  const endEnd = bodyEnd(
    b.at,
    b.half,
    d,
    input.next,
    reachB,
    false,
    input.cap === "square" && input.capEnd,
  );
  const hA = a.half;
  const hB = b.half;
  const corner = (at: Vec2, dl: number, dr: number): Corner => ({
    at,
    dl,
    dr,
  });
  const AL = corner(startEnd.left, -FRINGE, 2 * hA + FRINGE);
  const AR = corner(startEnd.right, 2 * hA + FRINGE, -FRINGE);
  const BL = corner(endEnd.left, -FRINGE, 2 * hB + FRINGE);
  const BR = corner(endEnd.right, 2 * hB + FRINGE, -FRINGE);
  const bodyCorners = [AL, AR, BL, BR] as const;
  const body = [
    [AL, AR, BL],
    [BL, AR, BR],
  ] as const;
  const fill = (
    end: typeof startEnd,
    v: StrokeEnd,
    joined: boolean,
  ): Triangle => {
    const h = v.half;
    const point: Corner = { at: v.at, dl: h, dr: h };
    if (!joined || end.leftInner === undefined) {
      return [point, point, point];
    }
    const l = end.left;
    const r = end.right;
    const leftC: Corner = { at: l, dl: -FRINGE, dr: 2 * h + FRINGE };
    const rightC: Corner = { at: r, dl: 2 * h + FRINGE, dr: -FRINGE };
    return end.leftInner ? [rightC, point, leftC] : [leftC, point, rightC];
  };
  const fills = [
    fill(startEnd, a, input.prev !== undefined),
    fill(endEnd, b, input.next !== undefined),
  ] as const;
  let joinFan: Triangle[] = [];
  let joinKind: JoinKind | undefined;
  if (input.next) {
    const d1 = normalize(sub(input.next, b.at));
    const turn = turnBetween(d, d1);
    joinKind = joinDrawn(input.join, turn, input.miterLimit);
    if (turn > 1e-6) {
      const path = joinPath(b.at, b.half, d, d1, joinKind);
      joinFan = fanTriangles(
        b.at,
        path,
        joinKind === "round" ? b.half : undefined,
      );
    }
  }
  const capFans: Triangle[] = [];
  if (input.cap === "round") {
    if (input.capStart) {
      capFans.push(
        ...fanTriangles(a.at, capPath(a.at, a.half, mul(d, -1)), a.half),
      );
    }
    if (input.capEnd) {
      capFans.push(...fanTriangles(b.at, capPath(b.at, b.half, d), b.half));
    }
  }
  return {
    bodyCorners,
    body,
    fills,
    joinFan,
    joinKind,
    capFans,
    reachA,
    reachB,
  };
}

function inTriangle(
  p: Vec2,
  t: Triangle,
): [number, number, number] | undefined {
  const [a, b, c] = t;
  const d = cross(sub(b.at, a.at), sub(c.at, a.at));
  if (Math.abs(d) < 1e-12) {
    return undefined;
  }
  const w1 = cross(sub(p, a.at), sub(c.at, a.at)) / d;
  const w2 = cross(sub(b.at, a.at), sub(p, a.at)) / d;
  const w0 = 1 - w1 - w2;
  const eps = -1e-9;
  return w0 >= eps && w1 >= eps && w2 >= eps ? [w0, w1, w2] : undefined;
}

/** A triangle's coverage at `p`: what the fragment stage computes, 0 outside it. */
export function triangleCoverage(p: Vec2, t: Triangle): number {
  const w = inTriangle(p, t);
  if (!w) {
    return 0;
  }
  const dl = w[0] * t[0].dl + w[1] * t[1].dl + w[2] * t[2].dl;
  const dr = w[0] * t[0].dr + w[1] * t[1].dr + w[2] * t[2].dr;
  return Math.min(1, Math.max(0, Math.min(dl, dr) + 0.5));
}

/** A segment's coverage at `p`: the largest of its pieces' (a draw takes `max`). */
export function segmentCoverage(p: Vec2, pieces: SegmentPieces): number {
  let best = 0;
  for (const t of [
    ...pieces.body,
    ...pieces.fills,
    ...pieces.joinFan,
    ...pieces.capFans,
  ]) {
    best = Math.max(best, triangleCoverage(p, t));
  }
  return best;
}

/**
 * The flags of a stroke vertex's second property word (strokeCull.slang):
 * `last` ends a polyline, `cut` marks where a source cut the line at a
 * tile's edge (no cap or join there), and `neighbor` a vertex repeated on
 * each side of a split, which a join reads but which draws nothing itself.
 */
export const STROKE_FLAGS = Object.freeze({
  last: 1,
  cut: 2,
  neighbor: 4,
});

/** What the kernels know of a vertex: whether it is placed (finite and in the set), and its flags. */
export interface VertexState {
  readonly placed: boolean;
  readonly flags: number;
}

/** What a segment draws: the decisions strokeCull.slang and strokes.slang both make. */
export interface SegmentRole {
  readonly drawn: boolean;
  readonly capStart: boolean;
  readonly capEnd: boolean;
  readonly joinedStart: boolean;
  readonly joinedEnd: boolean;
}

/**
 * Segment `i` (vertex `i` to `i + 1`) of a vertex stream, as the cull
 * (`cullStrokes`) and the vertex stage (`vsStrokes`) read it. A vertex that
 * isn't placed (a non-finite anchor, or past the set) is no vertex: it
 * draws nothing, and a line has no neighbor there, so it starts or ends the
 * line, with a cap unless the source cut it.
 */
export function segmentRole(
  vertices: readonly VertexState[],
  i: number,
): SegmentRole {
  const at = (k: number): VertexState =>
    vertices[k] ?? { placed: false, flags: STROKE_FLAGS.last };
  const here = at(i);
  const after = at(i + 1);
  const drawn =
    i + 1 < vertices.length &&
    here.placed &&
    after.placed &&
    (here.flags & (STROKE_FLAGS.last | STROKE_FLAGS.neighbor)) === 0 &&
    (after.flags & STROKE_FLAGS.neighbor) === 0;
  if (!drawn) {
    return {
      drawn: false,
      capStart: false,
      capEnd: false,
      joinedStart: false,
      joinedEnd: false,
    };
  }
  const startsLine =
    i === 0 || (at(i - 1).flags & STROKE_FLAGS.last) !== 0 || !at(i - 1).placed;
  const nextExists =
    (after.flags & STROKE_FLAGS.last) === 0 && at(i + 2).placed;
  const cutStart = (here.flags & STROKE_FLAGS.cut) !== 0;
  const cutEnd = (after.flags & STROKE_FLAGS.cut) !== 0;
  return {
    drawn: true,
    capStart: startsLine && !cutStart,
    capEnd: !nextExists && !cutEnd,
    joinedStart: !startsLine && !cutStart,
    joinedEnd: nextExists && !cutEnd,
  };
}

/** A polyline of screen points drawn as a stroke, for the tests. */
export interface PolylineStyle {
  readonly width: number;
  readonly join: JoinKind;
  readonly cap: CapKind;
  readonly miterLimit: number;
}

/**
 * The segments of a polyline of points as the kernel sees them: neighbors
 * where the line continues, caps at its ends, none at `cut` ends (a tile's
 * edge, where the source cut the line).
 */
export function polylineSegments(
  points: readonly Vec2[],
  style: PolylineStyle,
  cut: { readonly start?: boolean; readonly end?: boolean } = {},
): SegmentInput[] {
  const { width, fade } = effectiveWidth(style.width);
  void fade;
  const half = width / 2;
  const out: SegmentInput[] = [];
  const last = points.length - 1;
  for (let i = 0; i < last; i++) {
    const startJoined = i > 0;
    const endJoined = i + 1 < last;
    out.push({
      a: { at: points[i]!, half },
      b: { at: points[i + 1]!, half },
      prev: startJoined ? points[i - 1] : undefined,
      next: endJoined ? points[i + 2] : undefined,
      capStart: i === 0 && !cut.start,
      capEnd: i + 1 === last && !cut.end,
      join: style.join,
      cap: style.cap,
      miterLimit: style.miterLimit,
    });
  }
  return out;
}

/** A polyline's coverage at `p`: the largest over its segments. */
export function polylineCoverage(
  p: Vec2,
  points: readonly Vec2[],
  style: PolylineStyle,
  cut: { readonly start?: boolean; readonly end?: boolean } = {},
): number {
  const { fade } = effectiveWidth(style.width);
  let best = 0;
  for (const s of polylineSegments(points, style, cut)) {
    best = Math.max(best, segmentCoverage(p, segmentPieces(s)));
  }
  return best * fade;
}
