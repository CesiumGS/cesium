import { describe, expect, it } from "vitest";
import {
  EAST,
  edgeDrop,
  edgeGap,
  edgeNeighbors,
  edgePolylines,
  gapDepth,
  GAP_SLACK,
  indexDrawn,
  NORTH,
  ownsStrip,
  packSkirtRaise,
  SOUTH,
  unpackSkirtRaise,
  WEST,
  zipperStrip,
  type CrackTile,
  type EdgePolyline,
} from "../packages/core/src/globe/terrainCracks.ts";
import { rectangle } from "../packages/core/src/globe/TerrainSource.ts";
import type { TerrainHeights } from "../packages/core/src/globe/quantizedMesh.ts";

const Q = 32767;

/**
 * An n×n grid of a tile's surface, heights from `f(u, v)` in [0, 1]² (meters,
 * quantized over [min, max]).
 */
function grid(
  n: number,
  f: (u: number, v: number) => number,
  min = 0,
  max = 1000,
): TerrainHeights {
  const u: number[] = [];
  const v: number[] = [];
  const h: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const uu = Math.round((i / (n - 1)) * Q);
      const vv = Math.round((j / (n - 1)) * Q);
      u.push(uu);
      v.push(vv);
      h.push(Math.round(((f(uu / Q, vv / Q) - min) / (max - min)) * Q));
    }
  }
  return {
    u: Uint16Array.from(u),
    v: Uint16Array.from(v),
    h: Uint16Array.from(h),
    triangles: new Uint32Array(0),
    minimumHeight: min,
    maximumHeight: max,
  };
}

function tile(
  level: number,
  x: number,
  y: number,
  heights?: TerrainHeights,
): CrackTile {
  return { level, x, y, rectangle: rectangle({ level, x, y }), heights };
}

function polyline(points: [number, number][]): EdgePolyline {
  return {
    along: Float64Array.from(points.map((p) => p[0])),
    height: Float64Array.from(points.map((p) => p[1])),
    vertex: new Uint32Array(points.length),
  };
}

describe("terrain crack lookup (CS-1292)", () => {
  it("reads a tile's four edges, sorted along them, in meters", () => {
    const heights = grid(3, (u, v) => 100 * u + 10 * v);
    const t = tile(5, 3, 7, heights);
    const [west, south, east, north] = edgePolylines(heights, t.rectangle);
    expect(west!.along.length).toBe(3);
    expect(Array.from(west!.along)).toEqual(
      [...west!.along].sort((a, b) => a - b),
    );
    expect(west!.along[0]).toBeCloseTo(t.rectangle.south, 12);
    expect(north!.along[2]).toBeCloseTo(t.rectangle.east, 12);
    // Heights at the corners: f(0,0)=0, f(1,0)=100, f(1,1)=110, f(0,1)=10.
    expect(south!.height[2]).toBeCloseTo(100, 1);
    expect(east!.height[2]).toBeCloseTo(110, 1);
    expect(west!.height[2]).toBeCloseTo(10, 1);
  });

  it("finds the largest drop exactly, at either polyline's vertices", () => {
    const flat = polyline([
      [0, 10],
      [1, 10],
    ]);
    const tent = polyline([
      [0, 0],
      [0.25, 16],
      [1, 0],
    ]);
    expect(edgeDrop(flat, tent)).toBeCloseTo(10, 12);
    // The tent rises 6 m above the flat edge at its peak: the flat edge's
    // largest drop to it is negative there, its largest anywhere 10 m.
    expect(edgeDrop(tent, flat)).toBeCloseTo(6, 12);
    // A neighbor dipping at its own vertex: found there.
    const valley = polyline([
      [0, 10],
      [0.5, -5],
      [1, 10],
    ]);
    expect(edgeDrop(flat, valley)).toBeCloseTo(15, 12);
    // Only where they overlap.
    const right = polyline([
      [0.5, 0],
      [2, 0],
    ]);
    expect(edgeDrop(tent, right)).toBeCloseTo(16 * (0.5 / 0.75), 12);
    expect(
      edgeDrop(
        flat,
        polyline([
          [2, 0],
          [3, 0],
        ]),
      ),
    ).toBeUndefined();
  });

  it("finds drawn neighbors across an edge at the same, a coarser and finer levels", () => {
    const a = tile(4, 10, 5);
    const same = tile(4, 11, 5);
    const coarse = tile(3, 4, 2); // contains (4, 9, 5): a's west neighbor
    const fineN = tile(5, 20, 12); // (4, 10, 6)'s children facing south
    const fineN2 = tile(5, 21, 12);
    const index = indexDrawn([a, same, coarse, fineN, fineN2]);
    expect(edgeNeighbors(index, a, EAST)).toEqual([same]);
    expect(edgeNeighbors(index, a, WEST)).toEqual([coarse]);
    expect(new Set(edgeNeighbors(index, a, NORTH))).toEqual(
      new Set([fineN, fineN2]),
    );
    expect(edgeNeighbors(index, a, SOUTH)).toEqual([]);
    // A coarser tile that contains the tile itself is no neighbor.
    const parent = tile(3, 5, 2);
    expect(edgeNeighbors(indexDrawn([a, parent]), a, EAST)).toEqual([]);
  });

  it("wraps in longitude and stops at the poles", () => {
    const westmost = tile(2, 0, 3);
    const eastmost = tile(2, 7, 3);
    const index = indexDrawn([westmost, eastmost]);
    expect(edgeNeighbors(index, westmost, WEST)).toEqual([eastmost]);
    expect(edgeNeighbors(index, eastmost, EAST)).toEqual([westmost]);
    expect(edgeNeighbors(index, westmost, NORTH)).toBeUndefined();
    expect(edgeNeighbors(index, tile(2, 0, 0), SOUTH)).toBeUndefined();
  });

  it("calls edges matched, a gap, or unknown", () => {
    const f = (u: number, v: number) => 300 + 200 * Math.sin(u * 3 + v * 2);
    // Two same-level tiles sampling one surface: their shared edge matches.
    const a = tile(6, 30, 20);
    const b = tile(6, 31, 20);
    const span = 1 / 2;
    a.heights = grid(5, (u, v) => f(u * span, v));
    b.heights = grid(5, (u, v) => f(span + u * span, v));
    const index = indexDrawn([a, b]);
    const matched = edgeGap(index, a, EAST);
    expect(matched.kind).toBe("matched");
    // On a plane, a neighbor whose edge sags 40 m in its middle: a gap
    // that deep.
    const plane = (u: number, v: number) => 300 + 100 * u + 50 * v;
    const middle = (u: number, v: number) =>
      u === 0 && Math.abs(v - 0.5) < 1e-3;
    a.heights = grid(5, (u, v) => plane(u * span, v));
    const c = tile(
      6,
      31,
      20,
      grid(3, (u, v) => plane(span + u * span, v) - (middle(u, v) ? 40 : 0)),
    );
    const gap = edgeGap(indexDrawn([a, c]), a, EAST);
    expect(gap.kind).toBe("gap");
    expect(gap.drop).toBeGreaterThan(39);
    expect(gap.drop).toBeLessThan(41);
    expect(gapDepth(gap)).toBeCloseTo(gap.drop + gap.margin + GAP_SLACK, 9);
    // No neighbor drawn, or one without heights: unknown.
    expect(edgeGap(indexDrawn([a]), a, EAST).kind).toBe("unknown");
    expect(edgeGap(indexDrawn([a, tile(6, 31, 20)]), a, EAST).kind).toBe(
      "unknown",
    );
    expect(gapDepth(edgeGap(indexDrawn([a]), a, EAST))).toBeUndefined();
  });

  it("calls an edge unknown where its finer neighbors leave part of it uncovered", () => {
    const a = tile(
      4,
      10,
      5,
      grid(3, () => 100),
    );
    const half = tile(
      5,
      22,
      10,
      grid(3, () => 100),
    ); // the south half only
    expect(edgeGap(indexDrawn([a, half]), a, EAST).kind).toBe("unknown");
    // Or the north half only: the gap is at the edge's start.
    const northHalf = tile(
      5,
      22,
      11,
      grid(3, () => 100),
    );
    expect(edgeGap(indexDrawn([a, northHalf]), a, EAST).kind).toBe("unknown");
    const other = tile(
      5,
      22,
      11,
      grid(3, () => 100),
    );
    expect(edgeGap(indexDrawn([a, half, other]), a, EAST).kind).toBe("matched");
  });
});

describe("skirt words (CS-1292)", () => {
  it("raises each edge in 128ths of the deepest decoded skirt, never above the depth asked", () => {
    const baked = [80, 80, 40, 80];
    const { raise, scale } = packSkirtRaise(baked, [0, 12.34, 0, undefined]);
    expect(scale).toBe(80);
    const rises = unpackSkirtRaise(raise, scale);
    // Depth 0 is exact, for the scale and for half of it.
    expect(rises[0]).toBe(80);
    expect(rises[2]).toBe(40);
    // A sized edge hangs at least as deep as asked, within one step.
    expect(80 - rises[1]!).toBeGreaterThanOrEqual(12.34);
    expect(80 - rises[1]!).toBeLessThan(12.34 + 80 / 128);
    // Undefined keeps the decoded depth.
    expect(rises[3]).toBe(0);
  });

  it("rounds a rise below 1/128 of the scale to none", () => {
    // An upsampled tile's inner edge eight levels below its data tile's.
    const { raise, scale } = packSkirtRaise(
      [256, 1, 256, 256],
      [256, 0, 256, 256],
    );
    expect(raise).toBe(0);
    expect(scale).toBe(0);
    const seven = packSkirtRaise([256, 2, 256, 256], [256, 0, 256, 256]);
    expect(unpackSkirtRaise(seven.raise, seven.scale)[1]).toBe(2);
  });

  it("is today's skirts (scale 0) when nothing rises", () => {
    expect(
      packSkirtRaise([50, 50, 50, 50], [undefined, 60, 50, undefined]),
    ).toEqual({
      raise: 0,
      scale: 0,
    });
  });
});

describe("zipper strips (CS-1292)", () => {
  it("joins two polylines vertex to vertex where they overlap", () => {
    const rect = rectangle({ level: 10, x: 600, y: 400 });
    const a = polyline([
      [rect.south, 100],
      [(rect.south + rect.north) / 2, 120],
      [rect.north, 100],
    ]);
    const third = (rect.north - rect.south) / 3;
    const b = polyline([
      [rect.south, 90],
      [rect.south + third, 95],
      [rect.south + 2 * third, 99],
      [rect.north, 100],
    ]);
    const strip = zipperStrip(a, b, EAST, rect)!;
    expect(strip.heights.length).toBe(7);
    expect(strip.indices.length / 3).toBe(3 + 4 - 2);
    // Every vertex is used.
    expect(new Set(strip.indices).size).toBe(7);
    // No triangle is degenerate in along-edge order: each spans some length.
    for (let i = 0; i < strip.indices.length; i += 3) {
      const t = [0, 1, 2].map((k) => strip.along[strip.indices[i + k]!]!);
      expect(Math.max(...t) - Math.min(...t)).toBeGreaterThan(0);
    }
  });

  it("is built once per crack: by the finer tile, or the east or north of two", () => {
    const fine = tile(6, 1, 1);
    const coarse = tile(5, 0, 0);
    expect(ownsStrip(fine, WEST, coarse)).toBe(true);
    expect(ownsStrip(coarse, EAST, fine)).toBe(false);
    expect(ownsStrip(tile(6, 1, 1), EAST, tile(6, 2, 1))).toBe(true);
    expect(ownsStrip(tile(6, 2, 1), WEST, tile(6, 1, 1))).toBe(false);
  });
});
