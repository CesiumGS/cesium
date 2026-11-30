import { describe, expect, it } from "vitest";
import {
  ENTRY_VERTICES,
  FAN_STEPS,
  cutReaches,
  effectiveWidth,
  innerReach,
  joinDrawn,
  polylineCoverage,
  polylineSegments,
  segmentRole,
  STROKE_FLAGS,
  segmentPieces,
  turnBetween,
  type PolylineStyle,
  type Vec2,
} from "../packages/core/src/vector/strokeGeometry.ts";

/**
 * The stroke kernel's CPU twin (docs/design/vector-drawing.md, section 4.2;
 * CS-261, V2): the geometry strokes.slang mirrors, checked on the CPU
 * because the fake device draws nothing.
 */

const style = (over: Partial<PolylineStyle> = {}): PolylineStyle => ({
  width: 10,
  join: "round",
  cap: "round",
  miterLimit: 4,
  ...over,
});

const distanceToSegment = (p: Vec2, a: Vec2, b: Vec2): number => {
  const ab: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const l2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t =
    l2 === 0
      ? 0
      : Math.min(
          1,
          Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2),
        );
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
};
const distanceToLine = (p: Vec2, points: readonly Vec2[]): number =>
  Math.min(
    ...points
      .slice(0, -1)
      .map((a, i) => distanceToSegment(p, a, points[i + 1]!)),
  );

/** A small deterministic generator, so the property test is the same every run. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("the stroke's layout", () => {
  it("draws 30 vertices an entry: a body of 6, a fill of 3 at each end, a fan of 6 triangles", () => {
    expect(FAN_STEPS).toBe(6);
    expect(ENTRY_VERTICES).toBe(6 + 3 + 3 + 6 * 3);
    expect(ENTRY_VERTICES).toBe(30);
  });
});

describe("the inner cut's reach", () => {
  it("is (w / 2)·tan(θ / 2): zero on a straight line", () => {
    expect(innerReach(5, 0)).toBe(0);
    expect(innerReach(5, Math.PI / 2)).toBeCloseTo(5, 12);
    expect(innerReach(5, (2 * Math.PI) / 3)).toBeCloseTo(5 * Math.sqrt(3), 12);
    // And grows without bound toward a hairpin.
    expect(innerReach(5, Math.PI - 0.001)).toBeGreaterThan(1000);
  });

  it("measures the turn between directions: 0 straight, π at a hairpin", () => {
    expect(turnBetween([1, 0], [1, 0])).toBeCloseTo(0, 12);
    expect(turnBetween([1, 0], [0, 1])).toBeCloseTo(Math.PI / 2, 12);
    expect(turnBetween([1, 0], [0, -1])).toBeCloseTo(Math.PI / 2, 12);
    expect(turnBetween([1, 0], [-1, 0])).toBeCloseTo(Math.PI, 12);
  });

  it("cuts nothing on a straight line", () => {
    const a = { at: [0, 0] as Vec2, half: 5 };
    const b = { at: [100, 0] as Vec2, half: 5 };
    expect(cutReaches([1, 0], 100, a, b, [-100, 0], [200, 0])).toEqual({
      reachA: 0,
      reachB: 0,
    });
  });

  it("reaches (w / 2)·tan(θ / 2) along each joined end of a long segment", () => {
    const a = { at: [0, 0] as Vec2, half: 5 };
    const b = { at: [100, 0] as Vec2, half: 5 };
    // A right angle at B (the line turns up): reach 5.
    const r = cutReaches([1, 0], 100, a, b, undefined, [100, 50]);
    expect(r.reachA).toBe(0);
    expect(r.reachB).toBeCloseTo(5, 12);
    const pieces = segmentPieces({
      a,
      b,
      next: [100, 50],
      capStart: true,
      capEnd: false,
      join: "bevel",
      cap: "butt",
      miterLimit: 4,
    });
    expect(pieces.reachB).toBeCloseTo(5, 12);
    // The inner side is the left (the line turns up): its corner is cut
    // back by the reach, along the segment; the outer corner is square
    // at the vertex.
    const [, , BL, BR] = pieces.bodyCorners;
    expect(BL.at[0]).toBeCloseTo(100 - 5, 12);
    expect(BR.at[0]).toBeCloseTo(100, 12);
  });
});

describe("a hairpin of segments shorter than the reach", () => {
  // Out and back along nearly the same line: a turn near π at the tip, so
  // the reach (w / 2)·tan(θ / 2) is many times each segment's length.
  const points: Vec2[] = [
    [0, 0],
    [3, 0],
    [0, 0.2],
  ];

  it("cuts neither end, so no body inverts", () => {
    const segments = polylineSegments(points, style({ join: "bevel" }));
    for (const s of segments) {
      const p = segmentPieces(s);
      expect(p.reachA).toBe(0);
      expect(p.reachB).toBe(0);
      const [AL, AR, BL, BR] = p.bodyCorners;
      // The quad AL, BL, BR, AR keeps one winding (no bow tie).
      const quad = [AL, BL, BR, AR].map((c) => c.at);
      let sign = 0;
      for (let i = 0; i < 4; i++) {
        const o = quad[i]!;
        const q = quad[(i + 1) % 4]!;
        const r = quad[(i + 2) % 4]!;
        const z = (q[0] - o[0]) * (r[1] - q[1]) - (q[1] - o[1]) * (r[0] - q[0]);
        if (Math.abs(z) > 1e-9) {
          sign = sign === 0 ? Math.sign(z) : sign;
          expect(Math.sign(z)).toBe(sign);
        }
      }
    }
  });

  it("covers the stroke's own shape through the tip", () => {
    const s = style({ join: "round", cap: "round", width: 10 });
    // Points within half the width of the line, the tip's inside included.
    for (const p of [
      [3, 1],
      [2, -3],
      [1, 3],
      [3.5, 0.1],
    ] as Vec2[]) {
      expect(distanceToLine(p, points)).toBeLessThan(4);
      expect(polylineCoverage(p, points, s)).toBeGreaterThan(0.99);
    }
  });
});

describe("a miter beyond its limit", () => {
  it("is a bevel", () => {
    // A right angle's miter is √2 times the half width out: a limit of 1.5
    // keeps it, 1.2 turns it to a bevel.
    expect(joinDrawn("miter", Math.PI / 2, 1.5)).toBe("miter");
    expect(joinDrawn("miter", Math.PI / 2, 1.2)).toBe("bevel");
    // A sharper turn: 1 / cos(θ / 2) = 4 at θ = 2·acos(0.25).
    const sharp = 2 * Math.acos(0.25);
    expect(joinDrawn("miter", sharp - 0.01, 4)).toBe("miter");
    expect(joinDrawn("miter", sharp + 0.01, 4)).toBe("bevel");
    expect(joinDrawn("round", Math.PI / 2, 1)).toBe("round");
    expect(joinDrawn("bevel", 0.1, 100)).toBe("bevel");
  });

  it("reaches the miter's tip, or stops at the bevel's chord", () => {
    const points: Vec2[] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const reach = (limit: number) => {
      const [first] = polylineSegments(
        points,
        style({ join: "miter", cap: "butt", miterLimit: limit }),
      );
      const fan = segmentPieces(first!).joinFan;
      let far = 0;
      for (const t of fan) {
        for (const c of t) {
          far = Math.max(far, Math.hypot(c.at[0] - 100, c.at[1]));
        }
      }
      return far;
    };
    // The outer corner of a right angle: (105, -5), √50 from the vertex.
    expect(reach(1.5)).toBeGreaterThan(Math.sqrt(50) - 0.1);
    // A bevel: its chord's ends are 5 from the vertex (plus a fringe).
    expect(reach(1.2)).toBeLessThan(6.5);
    expect(
      polylineCoverage(
        [104, -4],
        points,
        style({ join: "miter", cap: "butt", miterLimit: 1.5 }),
      ),
    ).toBeGreaterThan(0.99);
    expect(
      polylineCoverage(
        [104, -4],
        points,
        style({ join: "miter", cap: "butt", miterLimit: 1.2 }),
      ),
    ).toBe(0);
  });
});

describe("caps", () => {
  const line: Vec2[] = [
    [0, 0],
    [100, 0],
  ];

  it("a butt cap ends at the vertex; a square cap half the width past; a round one a half disc", () => {
    const at = (x: number, cap: "butt" | "square" | "round") =>
      polylineCoverage([x, 0], line, style({ cap, width: 10 }));
    expect(at(-2, "butt")).toBe(0);
    expect(at(-2, "square")).toBeGreaterThan(0.99);
    expect(at(-2, "round")).toBeGreaterThan(0.99);
    // At the diagonal, past a round cap's curve but inside a square one.
    const corner = (cap: "round" | "square") =>
      polylineCoverage([-3.6, 3.6], line, style({ cap, width: 10 }));
    expect(corner("round")).toBeLessThan(0.5);
    expect(corner("square")).toBeGreaterThan(0.99);
    expect(at(-6.5, "square")).toBe(0);
  });

  it("a cut vertex draws no cap", () => {
    const capped = polylineSegments(line, style());
    expect(segmentPieces(capped[0]!).capFans.length).toBe(2 * FAN_STEPS);
    const cut = polylineSegments(line, style(), { start: true, end: true });
    expect(segmentPieces(cut[0]!).capFans.length).toBe(0);
    expect(polylineCoverage([-2, 0], line, style(), { start: true })).toBe(0);
    expect(polylineCoverage([102, 0], line, style(), { end: true })).toBe(0);
    // The cut end stops square at the vertex, with no square cap either.
    expect(
      polylineCoverage([-2, 0], line, style({ cap: "square" }), {
        start: true,
      }),
    ).toBe(0);
    // The other end keeps its cap.
    expect(
      polylineCoverage([102, 0], line, style(), { start: true }),
    ).toBeGreaterThan(0.99);
  });
});

describe("coverage", () => {
  it("antialiases across the edge: half at the edge, full inside, none a pixel out", () => {
    const line: Vec2[] = [
      [0, 0],
      [100, 0],
    ];
    const s = style({ width: 10, cap: "butt" });
    expect(polylineCoverage([50, 5], line, s)).toBeCloseTo(0.5, 6);
    expect(polylineCoverage([50, 4], line, s)).toBe(1);
    expect(polylineCoverage([50, 5.5], line, s)).toBeCloseTo(0, 6);
    expect(polylineCoverage([50, 6.5], line, s)).toBe(0);
  });

  it("fades a width under a pixel: one pixel wide, its coverage scaled", () => {
    expect(effectiveWidth(0.25)).toEqual({ width: 1, fade: 0.25 });
    expect(effectiveWidth(3)).toEqual({ width: 3, fade: 1 });
    const line: Vec2[] = [
      [0, 0],
      [100, 0],
    ];
    expect(
      polylineCoverage([50, 0], line, style({ width: 0.25, cap: "butt" })),
    ).toBeCloseTo(0.25, 6);
  });

  it("matches a round stroke's true shape on random lines (round joins and caps)", () => {
    const next = lcg(7);
    for (let trial = 0; trial < 12; trial++) {
      const points: Vec2[] = [];
      let x = 20;
      let y = 20;
      const n = 3 + Math.floor(next() * 5);
      for (let i = 0; i < n; i++) {
        points.push([x, y]);
        x += (next() - 0.4) * 60;
        y += (next() - 0.5) * 60;
      }
      const half = 4 + next() * 8;
      const s = style({ width: half * 2 });
      for (let k = 0; k < 150; k++) {
        const p: Vec2 = [x - 150 + next() * 300, y - 150 + next() * 300];
        const d = distanceToLine(p, points);
        const c = polylineCoverage(p, points, s);
        if (d <= half - 1.6) {
          expect(
            c,
            `inside ${d.toFixed(2)} of ${half.toFixed(2)}`,
          ).toBeGreaterThan(0.97);
        } else if (d >= half + 1.6) {
          expect(c, `outside ${d.toFixed(2)}`).toBe(0);
        }
      }
    }
  });
});

describe("what a segment draws, from its vertices' state", () => {
  const ok = (flags = 0) => ({ placed: true, flags });
  const gone = { placed: false, flags: 0 };
  const L = STROKE_FLAGS.last;

  it("caps a line's two ends and joins between", () => {
    const v = [ok(), ok(), ok(), ok(L)];
    expect(segmentRole(v, 0)).toMatchObject({
      drawn: true,
      capStart: true,
      joinedStart: false,
      capEnd: false,
      joinedEnd: true,
    });
    expect(segmentRole(v, 1)).toMatchObject({
      capStart: false,
      joinedStart: true,
      capEnd: false,
      joinedEnd: true,
    });
    expect(segmentRole(v, 2)).toMatchObject({ capEnd: true, joinedEnd: false });
  });

  it("treats a vertex that isn't placed as none: the line starts or ends beside it, with a cap", () => {
    // A non-finite vertex before: the segment starts a line (a cap).
    const before = [gone, ok(), ok(), ok(L)];
    expect(segmentRole(before, 1)).toMatchObject({
      capStart: true,
      joinedStart: false,
    });
    // After: it ends a line, though no LAST flag says so.
    const after = [ok(), ok(), ok(), gone];
    expect(segmentRole(after, 1)).toMatchObject({
      capEnd: true,
      joinedEnd: false,
    });
    // Past the set's end, the same.
    expect(segmentRole([ok(), ok(), ok()], 1)).toMatchObject({ capEnd: true });
    // A segment with an unplaced end draws nothing.
    expect(segmentRole([ok(), gone, ok(L)], 0).drawn).toBe(false);
    expect(segmentRole([ok(), gone, ok(L)], 1).drawn).toBe(false);
  });

  it("leaves no segment after a line's last vertex or beside a neighbor-only one", () => {
    const v = [ok(), ok(L), ok(), ok(L)];
    expect(segmentRole(v, 1).drawn).toBe(false);
    expect(segmentRole(v, 2).capStart).toBe(true);
    const n = STROKE_FLAGS.neighbor;
    const split = [ok(n), ok(), ok(), ok(n | L)];
    expect(segmentRole(split, 0).drawn).toBe(false);
    expect(segmentRole(split, 1)).toMatchObject({
      drawn: true,
      joinedStart: true,
    });
    expect(segmentRole(split, 2).drawn).toBe(false);
  });

  it("draws no cap or join at a vertex the source cut", () => {
    const c = STROKE_FLAGS.cut;
    const v = [ok(c), ok(), ok(c), ok(L)];
    expect(segmentRole(v, 0)).toMatchObject({
      capStart: false,
      joinedStart: false,
    });
    // Vertex 2 is cut mid-line: neither joined nor capped at it.
    expect(segmentRole(v, 1)).toMatchObject({
      capEnd: false,
      joinedEnd: false,
    });
  });
});
