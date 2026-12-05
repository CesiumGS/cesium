import { describe, expect, it } from "vitest";
import { rectangle } from "../packages/core/src/globe/TerrainSource.ts";
import type { TerrainHeights } from "../packages/core/src/globe/quantizedMesh.ts";
import {
  EAST,
  NORTH,
  SOUTH,
  WEST,
} from "../packages/core/src/globe/terrainCracks.ts";
import {
  buildSeams,
  centerRender,
  coversEdge,
  edgeRequest,
  planSeams,
  runStitchJob,
  type StitchPayload,
  exactRender,
  holderOf,
  seamCenter,
  seamGrid,
  seamLocation,
  seamVertex,
  snap,
  windsOutward,
  type SeamRef,
  type SeamTile,
} from "../packages/core/src/globe/terrainSeams.ts";
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";
import { splitHigh } from "../packages/core/src/math/transforms.ts";

const Q = 32767;
const DEG = Math.PI / 180;

/** The ground's height at a point, meters: relief over a few kilometers. */
function ground(lon: number, lat: number): number {
  return (
    2600 +
    900 * Math.sin(lon / (0.013 * DEG)) * Math.cos(lat / (0.017 * DEG)) +
    37 * Math.sin(lat / (0.0021 * DEG))
  );
}

interface PlantedTile extends SeamTile {
  /** The center the tile was given before it was made watertight. */
  ownCenter: [number, number, number];
}

/**
 * A watertight tile at an address: an n×n grid of its rectangle, heights
 * from `ground`, quantized over the tile's own range (as a quantized-mesh
 * tile's are), so a point two tiles share decodes to slightly different
 * heights in each. `quantize` overrides the range.
 */
function planted(
  level: number,
  x: number,
  y: number,
  n: number,
  quantize?: [number, number],
): PlantedTile {
  const rect = rectangle({ level, x, y });
  const u: number[] = [];
  const v: number[] = [];
  const raw: number[] = [];
  const triangles: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const uu = Math.round((i / (n - 1)) * Q);
      const vv = Math.round((j / (n - 1)) * Q);
      u.push(uu);
      v.push(vv);
      raw.push(
        ground(
          rect.west + (uu / Q) * (rect.east - rect.west),
          rect.south + (vv / Q) * (rect.north - rect.south),
        ),
      );
    }
  }
  for (let j = 0; j + 1 < n; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i;
      triangles.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
    }
  }
  const [min, max] = quantize ?? [Math.min(...raw) - 1, Math.max(...raw) + 1];
  const heights: TerrainHeights = {
    u: Uint16Array.from(u),
    v: Uint16Array.from(v),
    h: Uint16Array.from(
      raw.map((r) => Math.round(((r - min) / (max - min)) * Q)),
    ),
    triangles: Uint32Array.from(triangles),
    minimumHeight: min,
    maximumHeight: max,
  };
  // The decoder's center: the rectangle's middle at the middle height.
  const c = Ellipsoid.WGS84.cartographicToCartesian(
    {
      longitude: (rect.west + rect.east) / 2,
      latitude: (rect.south + rect.north) / 2,
      height: (min + max) / 2,
    },
    new Float64Array(3),
  );
  const ownCenter: [number, number, number] = [c[0]!, c[1]!, c[2]!];
  const p = new Float64Array(3);
  let radius = 0;
  for (let i = 0; i < u.length; i++) {
    seamVertex(heights, rect, i, 2 ** -30, p);
    radius = Math.max(
      radius,
      Math.hypot(p[0]! - c[0]!, p[1]! - c[1]!, p[2]! - c[2]!),
    );
  }
  return {
    level,
    x,
    y,
    rectangle: rect,
    heights,
    seam: { center: seamCenter(ownCenter), grid: seamGrid(radius) },
    ownCenter,
  };
}

// Near Zermatt: level 12 of the geographic tiling.
const X12 = Math.floor((7.75 + 180) / (180 / 2 ** 12));
const Y12 = Math.floor((46.0 + 90) / (180 / 2 ** 12));

/** An eye 1.5 km above the planted tiles, split as `splitVec3` splits it. */
function eyeOver(t: SeamTile): { hi: number[]; lo: number[] } {
  const r = t.rectangle;
  const e = Ellipsoid.WGS84.cartographicToCartesian(
    { longitude: r.east, latitude: (r.south + r.north) / 2, height: 4100.37 },
    new Float64Array(3),
  );
  const hi = Array.from(e, (x) => splitHigh(x));
  return { hi, lo: Array.from(e, (x, k) => Math.fround(x - hi[k]!)) };
}

/** A float32 offset, checked exact: `p - c` with no rounding. */
function exactLocal(p: ArrayLike<number>, c: ArrayLike<number>): number[] {
  const local = [0, 1, 2].map((k) => Math.fround(p[k]! - c[k]!));
  for (let k = 0; k < 3; k++) {
    expect(local[k]).toBe(p[k]! - c[k]!);
  }
  return local;
}

function bits(p: readonly number[]): string {
  return Array.from(new Uint32Array(Float32Array.from(p).buffer)).join(",");
}

/** Where the tile's own draw puts vertex `i` (the watertight path). */
function tileRender(
  t: SeamTile,
  i: number,
  eye: { hi: number[]; lo: number[] },
) {
  const p = new Float64Array(3);
  seamVertex(t.heights!, t.rectangle, i, t.seam!.grid, p);
  return exactRender(
    t.seam!.center,
    exactLocal(p, t.seam!.center),
    eye.hi,
    eye.lo,
  );
}

/** Where a stitch's draw (its holder's center) puts a ref. */
function stitchRender(
  r: SeamRef<SeamTile>,
  holder: SeamTile,
  eye: { hi: number[]; lo: number[] },
) {
  const p = new Float64Array(3);
  seamVertex(r.tile.heights!, r.tile.rectangle, r.vertex, r.tile.seam!.grid, p);
  return exactRender(
    holder.seam!.center,
    exactLocal(p, holder.seam!.center),
    eye.hi,
    eye.lo,
  );
}

/**
 * Every edge of the tiles' own triangles and the stitches, by render-space
 * vertex (float32 bits): how many triangles use it, and whether it lies on
 * the planted area's outer border.
 */
function edgeUses(
  tiles: readonly PlantedTile[],
  stitches: SeamRef<SeamTile>[][],
  eye: { hi: number[]; lo: number[] },
  border: (lon: number, lat: number) => boolean,
): { uses: Map<string, number>; onBorder: Set<string> } {
  const uses = new Map<string, number>();
  const onBorder = new Set<string>();
  const add = (a: [string, boolean], b: [string, boolean]) => {
    if (a[0] === b[0]) {
      return;
    }
    const key = a[0] < b[0] ? `${a[0]}|${b[0]}` : `${b[0]}|${a[0]}`;
    uses.set(key, (uses.get(key) ?? 0) + 1);
    if (a[1] && b[1]) {
      onBorder.add(key);
    }
  };
  const vertex = (t: SeamTile, i: number, at: number[]): [string, boolean] => {
    const [lon, lat] = seamLocation(t.heights!, t.rectangle, i);
    return [bits(at), border(lon, lat)];
  };
  for (const t of tiles) {
    const tri = t.heights!.triangles;
    for (let k = 0; k < tri.length; k += 3) {
      const v = [0, 1, 2].map((s) =>
        vertex(t, tri[k + s]!, tileRender(t, tri[k + s]!, eye)),
      );
      add(v[0]!, v[1]!);
      add(v[1]!, v[2]!);
      add(v[2]!, v[0]!);
    }
  }
  for (const triangle of stitches) {
    const holder = holderOf(triangle);
    const v = triangle.map((r) =>
      vertex(r.tile, r.vertex, stitchRender(r, holder, eye)),
    );
    add(v[0]!, v[1]!);
    add(v[1]!, v[2]!);
    add(v[2]!, v[0]!);
  }
  return { uses, onBorder };
}

function trianglesOf(
  seams: { triangles: SeamRef<SeamTile>[] }[],
): SeamRef<SeamTile>[][] {
  const out: SeamRef<SeamTile>[][] = [];
  for (const s of seams) {
    for (let k = 0; k < s.triangles.length; k += 3) {
      out.push(s.triangles.slice(k, k + 3));
    }
  }
  return out;
}

/** The planted area's outer border: within a hair of its rectangle's sides. */
function borderOf(tiles: readonly SeamTile[]) {
  const west = Math.min(...tiles.map((t) => t.rectangle.west));
  const east = Math.max(...tiles.map((t) => t.rectangle.east));
  const south = Math.min(...tiles.map((t) => t.rectangle.south));
  const north = Math.max(...tiles.map((t) => t.rectangle.north));
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-11;
  return (lon: number, lat: number) =>
    near(lon, west) || near(lon, east) || near(lat, south) || near(lat, north);
}

/** A level change: a level-12 tile and the two level-13 tiles east of it. */
function levelChange(x12 = X12, y12 = Y12) {
  const coarse = planted(12, x12, y12, 5);
  const south = planted(13, 2 * (x12 + 1), 2 * y12, 5);
  const north = planted(13, 2 * (x12 + 1), 2 * y12 + 1, 7);
  return { coarse, south, north, tiles: [coarse, south, north] };
}

describe("watertight terrain seams (CS-1640)", () => {
  it("snaps to a power-of-two grid that keeps four radii exact in float32", () => {
    const g = seamGrid(1500);
    expect(Number.isInteger(Math.log2(g))).toBe(true);
    expect((4 * 1500) / g).toBeLessThanOrEqual(2 ** 24);
    expect((4 * 1500) / (g / 2)).toBeGreaterThan(2 ** 24);
    expect(snap(1234.56789, 2 ** -11) % 2 ** -11).toBe(0);
    expect(seamCenter([1.4, -2.6, 3.5])).toEqual([1, -3, 4]);
  });

  it("places every vertex a level change's stitch shares with a tile bit for bit, and leaves no T-junction", () => {
    checkLevelChange(X12, Y12);
  });

  it("does the same west of the prime meridian, where Earth-fixed x is negative", () => {
    const x12 = Math.floor((-100 + 180) / (180 / 2 ** 12));
    const y12 = Math.floor((40 + 90) / (180 / 2 ** 12));
    const t = planted(13, 2 * x12, 2 * y12, 5);
    expect(t.seam!.center[0]).toBeLessThan(0);
    checkLevelChange(x12, y12);
  });

  const checkLevelChange = (x12: number, y12: number) => {
    const { coarse, south, north, tiles } = levelChange(x12, y12);
    const set = buildSeams(tiles);
    // The coarse tile's east edge and the two fine tiles' west edges, and
    // the fine pair's shared edge, are closed.
    expect(set.closed.get(coarse)![EAST]).toBe(true);
    expect(set.closed.get(south)![WEST]).toBe(true);
    expect(set.closed.get(north)![WEST]).toBe(true);
    expect(set.closed.get(south)![NORTH]).toBe(true);
    expect(set.closed.get(north)![SOUTH]).toBe(true);
    const eye = eyeOver(coarse);
    const stitches = trianglesOf(set.seams);
    expect(stitches.length).toBeGreaterThan(0);
    // Each stitch vertex is one of its tile's own, and lands where that
    // tile's own draw puts it, to the bit.
    for (const triangle of stitches) {
      const holder = holderOf(triangle);
      for (const r of triangle) {
        expect(r.vertex).toBeLessThan(r.tile.heights!.u.length);
        expect(bits(stitchRender(r, holder, eye))).toBe(
          bits(tileRender(r.tile, r.vertex, eye)),
        );
      }
    }
    // Watertight: every edge two triangles share, but the planted area's border.
    const { uses, onBorder } = edgeUses(tiles, stitches, eye, borderOf(tiles));
    for (const [key, n] of uses) {
      if (onBorder.has(key)) {
        expect(n).toBeLessThanOrEqual(2);
      } else {
        expect(n, `edge ${key}`).toBe(2);
      }
    }
  };

  it("closes a corner where four tiles of one level meet", () => {
    const x = 2 * X12;
    const y = 2 * Y12;
    const tiles = [
      planted(13, x, y, 4),
      planted(13, x + 1, y, 5),
      planted(13, x, y + 1, 6),
      planted(13, x + 1, y + 1, 4),
    ];
    const set = buildSeams(tiles);
    expect(set.seams.some((s) => s.kind === "corner")).toBe(true);
    // The four ends on the planted area's border stay open; the middle closes.
    expect(set.openCorners).toBe(4);
    const eye = eyeOver(tiles[0]!);
    const { uses, onBorder } = edgeUses(
      tiles,
      trianglesOf(set.seams),
      eye,
      borderOf(tiles),
    );
    for (const [key, n] of uses) {
      expect(n, `edge ${key}`).toBe(onBorder.has(key) ? n : 2);
      expect(n).toBeLessThanOrEqual(2);
    }
  });

  it("shares a vertex outright where both tiles decode it to one float64 value", () => {
    const x = 2 * X12;
    const y = 2 * Y12;
    // One height range for both: a shared point decodes to the same height.
    const range: [number, number] = [1000, 4000];
    const a = planted(13, x, y, 5, range);
    const b = planted(13, x + 1, y, 5, range);
    const set = buildSeams([a, b]);
    expect(set.closed.get(a)![EAST]).toBe(true);
    expect(set.seams.filter((s) => s.kind === "edge")).toEqual([]);
    const eye = eyeOver(a);
    const { uses, onBorder } = edgeUses([a, b], [], eye, borderOf([a, b]));
    for (const [key, n] of uses) {
      expect(n).toBe(onBorder.has(key) ? n : 2);
    }
  });

  it("builds each planned edge on its own, from its few vertices, as the whole set builds it (CS-1734)", () => {
    const x = 2 * X12;
    const y = 2 * Y12;
    const cases = [
      levelChange().tiles,
      [
        planted(13, x, y, 4),
        planted(13, x + 1, y, 5),
        planted(13, x, y + 1, 6),
        planted(13, x + 1, y + 1, 4),
      ],
    ];
    for (const tiles of cases) {
      const whole = buildSeams(tiles);
      const plan = planSeams(tiles);
      const payload: StitchPayload = {
        requests: plan.edges.map((e) => edgeRequest(e.key, e)),
      };
      // As a worker receives it: a structured clone.
      const { replies } = runStitchJob(structuredClone(payload));
      const eye = eyeOver(tiles[0]!);
      const own = new Set<string>();
      for (const t of tiles) {
        for (let i = 0; i < t.heights!.u.length; i++) {
          own.add(bits(tileRender(t, i, eye)));
        }
      }
      const centers = new Map(
        tiles.map((t) => [`${t.level}/${t.x}/${t.y}`, t.seam!.center]),
      );
      for (const reply of replies) {
        expect(reply.ok).toBe(true);
        const seam = whole.seams.find((s) => s.key === reply.key);
        const triangles = reply.pieces.reduce(
          (n, p) => n + p.indices.length / 3,
          0,
        );
        expect(triangles).toBe((seam?.triangles.length ?? 0) / 3);
        // Every vertex the worker placed is one of the tiles' own, to the bit.
        for (const piece of reply.pieces) {
          const center = centers.get(piece.holder)!;
          for (let i = 0; i < piece.positions.length / 3; i++) {
            const local = Array.from(
              piece.positions.subarray(i * 3, i * 3 + 3),
            );
            expect(
              own.has(bits(exactRender(center, local, eye.hi, eye.lo))),
            ).toBe(true);
          }
        }
      }
    }
  });

  it("plans coverage by address alone: no gap and no overlap along the edge", () => {
    const { coarse, south, north } = levelChange();
    expect(coversEdge(coarse, EAST, [south, north])).toBe(true);
    expect(coversEdge(coarse, EAST, [north, south])).toBe(true);
    expect(coversEdge(coarse, EAST, [south])).toBe(false);
    // An overlap: the level-13 tile and its own parent's neighbor at 12.
    const parent = planted(12, X12 + 1, Y12, 3);
    expect(coversEdge(coarse, EAST, [parent])).toBe(true);
    expect(coversEdge(coarse, EAST, [parent, south])).toBe(false);
    expect(coversEdge(coarse, EAST, [south, parent, north])).toBe(false);
    // Finer by two levels: four tiles in a run.
    const fine = [0, 1, 2, 3].map((k) =>
      planted(14, 4 * (X12 + 1), 4 * Y12 + k, 3),
    );
    expect(coversEdge(coarse, EAST, fine)).toBe(true);
    expect(coversEdge(coarse, EAST, [fine[0]!, fine[1]!, fine[3]!])).toBe(
      false,
    );
  });

  it("leaves an edge to its skirt where the drawn neighbors don't cover it", () => {
    const { coarse, south } = levelChange();
    const set = buildSeams([coarse, south]);
    expect(set.closed.get(coarse)?.[EAST] ?? false).toBe(false);
    expect(set.closed.get(south)?.[WEST] ?? false).toBe(false);
    expect(set.skipped.cover).toBe(1);
    // A neighbor that wasn't decoded watertight closes nothing either.
    const { north } = levelChange();
    const plain = { ...north, seam: undefined };
    const mixed = buildSeams([coarse, south, plain]);
    expect(mixed.closed.get(coarse)?.[EAST] ?? false).toBe(false);
    // The south tile's edge toward it is left to a plain neighbor.
    expect(mixed.skipped.plain).toBeGreaterThan(0);
  });

  it("leaves out the seams of a tile in a morph", () => {
    const { coarse, south, north, tiles } = levelChange();
    const set = buildSeams(tiles, new Set([north]));
    expect(set.skipped.morph).toBeGreaterThan(0);
    expect(set.closed.get(coarse)?.[EAST] ?? false).toBe(false);
    expect(set.closed.get(north)?.[SOUTH] ?? false).toBe(false);
    expect(set.closed.get(south)?.[NORTH] ?? false).toBe(false);
  });

  it("today's path, each tile from its own center in float32, puts shared points apart", () => {
    // The hypothesis CS-1292 left: the same float64 point, placed relative
    // to two centers, rounds to two render-space positions.
    const { coarse, south, north, tiles } = levelChange();
    const eye = eyeOver(coarse);
    const set = buildSeams(tiles);
    let differ = 0;
    let shared = 0;
    for (const triangle of trianglesOf(set.seams)) {
      const holder = holderOf(triangle) as PlantedTile;
      for (const r of triangle) {
        if (r.tile === holder) {
          continue;
        }
        shared++;
        const p = new Float64Array(3);
        seamVertex(
          r.tile.heights!,
          r.tile.rectangle,
          r.vertex,
          r.tile.seam!.grid,
          p,
        );
        const own = (r.tile as PlantedTile).ownCenter;
        const fromOwn = centerRender(
          own,
          [0, 1, 2].map((k) => Math.fround(p[k]! - own[k]!)),
          eye.hi,
          eye.lo,
        );
        const fromHolder = centerRender(
          holder.ownCenter,
          [0, 1, 2].map((k) => Math.fround(p[k]! - holder.ownCenter[k]!)),
          eye.hi,
          eye.lo,
        );
        if (bits(fromOwn) !== bits(fromHolder)) {
          differ++;
        }
      }
    }
    expect(shared).toBeGreaterThan(0);
    expect(differ).toBeGreaterThan(0);
    void south;
    void north;
  });
  it("winds every stitch like the tiles' own triangles, on all four edges and at a corner", () => {
    // Tiles' own winding is the reference: counterclockwise from outside.
    const own = planted(13, 2 * X12, 2 * Y12, 4);
    const p = [0, 1, 2].map(() => new Float64Array(3));
    const at = (t: SeamTile, i: number, out: Float64Array) =>
      seamVertex(t.heights!, t.rectangle, i, t.seam!.grid, out);
    const tri = own.heights!.triangles;
    for (let k = 0; k < tri.length; k += 3) {
      for (let s = 0; s < 3; s++) {
        at(own, tri[k + s]!, p[s]!);
      }
      expect(windsOutward(p[0]!, p[1]!, p[2]!)).toBe(true);
    }
    // A coarse tile with a finer pair on each side in turn.
    const sets: [string, SeamTile[]][] = [];
    for (const [name, dx, dy] of [
      ["east", 1, 0],
      ["west", -1, 0],
      ["north", 0, 1],
      ["south", 0, -1],
    ] as const) {
      const coarse = planted(12, X12, Y12, 5);
      const fine: SeamTile[] = [];
      for (let k = 0; k < 2; k++) {
        const fx = dx === 0 ? 2 * X12 + k : 2 * (X12 + dx) + (dx < 0 ? 1 : 0);
        const fy = dy === 0 ? 2 * Y12 + k : 2 * (Y12 + dy) + (dy < 0 ? 1 : 0);
        fine.push(planted(13, fx, fy, 5 + 2 * k));
      }
      sets.push([name, [coarse, ...fine]]);
    }
    const x = 2 * X12;
    const y = 2 * Y12;
    sets.push([
      "corner",
      [
        planted(13, x, y, 4),
        planted(13, x + 1, y, 5),
        planted(13, x, y + 1, 6),
        planted(13, x + 1, y + 1, 4),
      ],
    ]);
    for (const [name, tiles] of sets) {
      const set = buildSeams(tiles);
      expect(set.seams.length, name).toBeGreaterThan(0);
      for (const triangle of trianglesOf(set.seams)) {
        triangle.forEach((r, s) => at(r.tile, r.vertex, p[s]!));
        expect(windsOutward(p[0]!, p[1]!, p[2]!), name).toBe(true);
      }
    }
  });

  it("states what holds for an eye more than 2^24 m from the tile", () => {
    const { coarse, south } = levelChange();
    // An eye 30,000 km out along the tile's direction: its whole-meter offset
    // from a center is beyond float32's exact integers (2^24 m).
    const c = coarse.seam!.center;
    const norm = Math.hypot(...c);
    const eyeAt = c.map((x) => (x / norm) * (norm + 3e7));
    const hi = eyeAt.map((x) => splitHigh(x));
    const lo = eyeAt.map((x, k) => Math.fround(x - hi[k]!));
    expect(Math.abs(c[0] - hi[0]!)).toBeGreaterThan(2 ** 24);
    const p = new Float64Array(3);
    seamVertex(south.heights!, south.rectangle, 0, south.seam!.grid, p);
    const render = exactRender(
      south.seam!.center,
      exactLocal(p, south.seam!.center),
      hi,
      lo,
    );
    // What holds: the placement is within a few meters of the true offset
    // from the eye. Bit-identity between two centers isn't promised.
    for (let k = 0; k < 3; k++) {
      expect(Math.abs(render[k]! - (p[k]! - eyeAt[k]!))).toBeLessThan(4);
    }
  });
});
