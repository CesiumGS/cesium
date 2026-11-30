import { describe, expect, it } from "vitest";
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";
import { vec3 } from "../packages/core/src/math/vec3.ts";
import { BUILT_IN_JOB_TYPES } from "../packages/core/src/io/workerDecoders.ts";
import {
  FILL_TRIANGULATE_JOB,
  fillJobTransfer,
  fillOutlines,
  maxEdgeAngle,
  triangulateFills,
  triangulatePolygon,
  type FillMesh,
} from "../packages/core/src/vector/fills.ts";

/**
 * Fills (docs/design/vector-drawing.md, section 4.3; CS-261, V3): polygons
 * with holes as triangles on the ellipsoid, and their outlines as stroke
 * lines. The functions are pure, so every test runs them as they are.
 */

const WGS84 = Ellipsoid.WGS84;
const DEG = Math.PI / 180;

/** A ring from [lon, lat] pairs, at height 0. */
const ring = (...pairs: Array<[number, number]>): number[] =>
  pairs.flatMap(([lon, lat]) => [lon, lat, 0]);

const rectangle = (w: number, s: number, e: number, n: number): number[] =>
  ring([w, s], [e, s], [e, n], [w, n]);

const triangleAt = (mesh: FillMesh, t: number): number[][] =>
  [0, 1, 2].map((k) => {
    const v = mesh.indices[t * 3 + k]! * 3;
    return [mesh.positions[v]!, mesh.positions[v + 1]!, mesh.positions[v + 2]!];
  });

const area = (tri: number[][]): number => {
  const [a, b, c] = tri;
  const u = [b![0]! - a![0]!, b![1]! - a![1]!, b![2]! - a![2]!];
  const w = [c![0]! - a![0]!, c![1]! - a![1]!, c![2]! - a![2]!];
  return (
    Math.hypot(
      u[1]! * w[2]! - u[2]! * w[1]!,
      u[2]! * w[0]! - u[0]! * w[2]!,
      u[0]! * w[1]! - u[1]! * w[0]!,
    ) / 2
  );
};

const totalArea = (mesh: FillMesh): number => {
  let sum = 0;
  for (let t = 0; t < mesh.indices.length / 3; t++) {
    sum += area(triangleAt(mesh, t));
  }
  return sum;
};

/** The geodetic longitude and latitude (degrees) and height of a point. */
const geodetic = (p: number[]): [number, number, number] => {
  const c = WGS84.cartesianToCartographic(vec3(p[0], p[1], p[2]), {
    longitude: 0,
    latitude: 0,
    height: 0,
  })!;
  return [c.longitude / DEG, c.latitude / DEG, c.height];
};

const centroid = (tri: number[][]): number[] =>
  [0, 1, 2].map((k) => (tri[0]![k]! + tri[1]![k]! + tri[2]![k]!) / 3);

/** A small deterministic generator. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** The most a mesh's triangles lie below the ellipsoid, and its highest point above it, over sampled interior points. */
function sag(mesh: FillMesh, samples = 4): { below: number; above: number } {
  const next = lcg(11);
  let below = 0;
  let above = 0;
  for (let t = 0; t < mesh.indices.length / 3; t++) {
    const tri = triangleAt(mesh, t);
    for (let k = 0; k < samples; k++) {
      let u = next();
      let v = next();
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      const p = [0, 1, 2].map(
        (c) => tri[0]![c]! * (1 - u - v) + tri[1]![c]! * u + tri[2]![c]! * v,
      );
      const h = geodetic(p)[2];
      below = Math.min(below, h);
      above = Math.max(above, h);
    }
  }
  return { below: -below, above };
}

describe("a fill's triangles", () => {
  it("cover a rectangle: its area on the ellipsoid, wound outward", () => {
    const mesh = triangulatePolygon([rectangle(10, 20, 11, 21)]);
    expect(mesh.indices.length).toBeGreaterThanOrEqual(6);
    // A 1° box: about 111.3 km by 104 km at 20.5° latitude.
    const expected =
      WGS84.maximumRadius ** 2 *
      (1 * DEG) *
      (Math.sin(21 * DEG) - Math.sin(20 * DEG));
    expect(totalArea(mesh) / expected).toBeGreaterThan(0.99);
    expect(totalArea(mesh) / expected).toBeLessThan(1.01);
    for (let t = 0; t < mesh.indices.length / 3; t++) {
      const tri = triangleAt(mesh, t);
      const [a, b, c] = tri;
      const u = [b![0]! - a![0]!, b![1]! - a![1]!, b![2]! - a![2]!];
      const w = [c![0]! - a![0]!, c![1]! - a![1]!, c![2]! - a![2]!];
      const n = [
        u[1]! * w[2]! - u[2]! * w[1]!,
        u[2]! * w[0]! - u[0]! * w[2]!,
        u[0]! * w[1]! - u[1]! * w[0]!,
      ];
      const up = centroid(tri);
      expect(n[0]! * up[0]! + n[1]! * up[1]! + n[2]! * up[2]!).toBeGreaterThan(
        0,
      );
    }
  });

  it("take a ring with two holes: their area is left out and no triangle lies in a hole", () => {
    const outer = rectangle(0, 0, 3, 2);
    const holeA = ring([0.5, 0.5], [0.5, 1.5], [1.2, 1.5], [1.2, 0.5]);
    const holeB = ring([1.8, 0.4], [2.6, 0.4], [2.6, 1.0], [1.8, 1.0]);
    const mesh = triangulatePolygon([outer, holeA, holeB]);
    const solid = triangulatePolygon([outer]);
    const holes =
      totalArea(triangulatePolygon([holeA])) +
      totalArea(triangulatePolygon([holeB]));
    expect(totalArea(mesh) / (totalArea(solid) - holes)).toBeGreaterThan(0.995);
    expect(totalArea(mesh) / (totalArea(solid) - holes)).toBeLessThan(1.005);
    const inside = (
      lon: number,
      lat: number,
      a: number,
      b: number,
      c: number,
      d: number,
    ) => lon > a && lon < c && lat > b && lat < d;
    for (let t = 0; t < mesh.indices.length / 3; t++) {
      const [lon, lat] = geodetic(centroid(triangleAt(mesh, t)));
      expect(inside(lon, lat, 0.5, 0.5, 1.2, 1.5), `${lon},${lat}`).toBe(false);
      expect(inside(lon, lat, 1.8, 0.4, 2.6, 1.0), `${lon},${lat}`).toBe(false);
    }
  });

  it("are none for a degenerate ring: no area, too few or repeated vertices", () => {
    const none = (rings: number[][]) => {
      const mesh = triangulatePolygon(rings);
      expect(mesh.indices.length).toBe(0);
      expect(mesh.positions.length).toBe(0);
    };
    none([ring([0, 0], [1, 1], [2, 2], [3, 3])]);
    none([ring([0, 0], [1, 0])]);
    none([ring([5, 5], [5, 5], [5, 5], [5, 5])]);
    none([]);
    none([[]]);
    // A hole with no area leaves the fill whole.
    const withFlat = triangulatePolygon([
      rectangle(0, 0, 1, 1),
      ring([0.2, 0.2], [0.4, 0.4], [0.6, 0.6]),
    ]);
    expect(
      totalArea(withFlat) /
        totalArea(triangulatePolygon([rectangle(0, 0, 1, 1)])),
    ).toBeCloseTo(1, 2);
    // A closed ring (its first vertex repeated at the end) is the same ring.
    const closed = triangulatePolygon([
      ring([0, 0], [1, 0], [1, 1], [0, 1], [0, 0]),
    ]);
    expect(
      totalArea(closed) /
        totalArea(triangulatePolygon([rectangle(0, 0, 1, 1)])),
    ).toBeCloseTo(1, 6);
  });

  it("across the antimeridian are one fill with no edge the long way round", () => {
    const mesh = triangulatePolygon([rectangle(170, -10, 190, 10)]);
    const expected =
      WGS84.maximumRadius ** 2 *
      (20 * DEG) *
      (Math.sin(10 * DEG) - Math.sin(-10 * DEG));
    expect(totalArea(mesh) / expected).toBeGreaterThan(0.98);
    expect(totalArea(mesh) / expected).toBeLessThan(1.02);
    // Vertices on both sides of the meridian, and none an ocean away.
    const lons = new Set<string>();
    let far = 0;
    for (let t = 0; t < mesh.indices.length / 3; t++) {
      const tri = triangleAt(mesh, t);
      for (let k = 0; k < 3; k++) {
        const [lon] = geodetic(tri[k]!);
        lons.add(lon > 0 ? "east" : "west");
        const next = tri[(k + 1) % 3]!;
        far = Math.max(
          far,
          Math.hypot(
            tri[k]![0]! - next[0]!,
            tri[k]![1]! - next[1]!,
            tri[k]![2]! - next[2]!,
          ),
        );
      }
    }
    expect([...lons].sort()).toEqual(["east", "west"]);
    // No edge longer than the tolerance's step, plus the ring's own sides.
    expect(far).toBeLessThan(
      WGS84.maximumRadius * maxEdgeAngle(100, WGS84) * 1.1,
    );
    // Written the other way round (as longitudes in [-180, 180]) it is the same fill.
    const wrapped = triangulatePolygon([
      ring([170, -10], [-170, -10], [-170, 10], [170, 10]),
    ]);
    expect(totalArea(wrapped) / totalArea(mesh)).toBeGreaterThan(0.99);
    expect(totalArea(wrapped) / totalArea(mesh)).toBeLessThan(1.01);
  });

  it("round a pole are a cap, triangulated in the plane tangent there", () => {
    for (const sign of [1, -1]) {
      const lat = 80 * sign;
      const eight = Array.from({ length: 8 }, (_, k): [number, number] => [
        -180 + 45 * k,
        lat,
      ]);
      const mesh = triangulatePolygon([
        ring(...(sign > 0 ? eight : [...eight].reverse())),
      ]);
      expect(mesh.indices.length).toBeGreaterThan(0);
      // The cap's area, 2πR²(1 − sin(90° − 10°)) on a sphere: a ring of 8
      // vertices joined straight in longitude and latitude, subdivided.
      const cap =
        2 * Math.PI * WGS84.minimumRadius ** 2 * (1 - Math.sin(80 * DEG));
      expect(totalArea(mesh) / cap).toBeGreaterThan(0.95);
      expect(totalArea(mesh) / cap).toBeLessThan(1.1);
      // The pole itself is covered: a triangle's vertex or interior is on it.
      let nearest = Infinity;
      for (let v = 0; v < mesh.positions.length / 3; v++) {
        nearest = Math.min(
          nearest,
          Math.hypot(
            mesh.positions[v * 3]!,
            mesh.positions[v * 3 + 1]!,
            mesh.positions[v * 3 + 2]! - sign * WGS84.radii[2]!,
          ),
        );
      }
      expect(nearest).toBeLessThan(
        WGS84.maximumRadius * maxEdgeAngle(100, WGS84),
      );
    }
  });

  it("the size of a large country follow the ellipsoid within the chord tolerance", () => {
    // About 2,900 km across, in a few vertices: a country's outline.
    const country = ring(
      [-10, 36],
      [8, 33],
      [30, 38],
      [34, 52],
      [10, 58],
      [-8, 50],
    );
    for (const tolerance of [100, 25]) {
      const mesh = triangulatePolygon([country], { chordTolerance: tolerance });
      expect(mesh.truncated).toBe(false);
      const { below, above } = sag(mesh, 6);
      // Under the surface by at most the tolerance, never over it.
      expect(below, `${tolerance} m`).toBeLessThanOrEqual(tolerance);
      expect(above).toBeLessThan(1e-3);
      // And near it: the subdivision isn't finer than it needs to be.
      expect(below).toBeGreaterThan(tolerance * 0.05);
    }
    // Finer for a smaller tolerance.
    const coarse = triangulatePolygon([country], { chordTolerance: 100 });
    const fine = triangulatePolygon([country], { chordTolerance: 25 });
    expect(fine.indices.length).toBeGreaterThan(coarse.indices.length * 2);
    // Without subdividing a triangle this size would sag by kilometers.
    const none = triangulatePolygon([country], { chordTolerance: 1e6 });
    expect(sag(none).below).toBeGreaterThan(10_000);
  });

  it("stop subdividing at the most triangles asked for, and say so", () => {
    const country = ring(
      [-10, 36],
      [8, 33],
      [30, 38],
      [34, 52],
      [10, 58],
      [-8, 50],
    );
    const capped = triangulatePolygon([country], {
      chordTolerance: 25,
      maxTriangles: 2_000,
    });
    expect(capped.truncated).toBe(true);
    expect(capped.indices.length / 3).toBeLessThanOrEqual(2_000);
    expect(capped.indices.length).toBeGreaterThan(0);
  });

  it("keep the rings' own heights on the boundary", () => {
    const high = [0, 0, 500, 1, 0, 500, 1, 1, 500, 0, 1, 500];
    const mesh = triangulatePolygon([high]);
    for (let v = 0; v < mesh.positions.length / 3; v++) {
      const h = geodetic([
        mesh.positions[v * 3]!,
        mesh.positions[v * 3 + 1]!,
        mesh.positions[v * 3 + 2]!,
      ])[2];
      expect(h).toBeCloseTo(500, 3);
    }
  });
});

describe("a fill's outline", () => {
  // A polygon a tile's extent clipped: its east side lies on the tile's edge.
  const tile = { west: 0, south: 0, east: 1, north: 1 };
  const clipped = ring(
    [0.2, 0.1],
    [0.9, 0.15],
    [1, 0.4],
    [1, 0.8],
    [0.7, 0.9],
    [0.3, 0.7],
  );

  it("is the ring as one closed line where nothing lies on a tile's edge", () => {
    const lines = fillOutlines([rectangle(10, 10, 11, 11)]);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.cutStart).toBeUndefined();
    expect(lines[0]!.cutEnd).toBeUndefined();
    const p = lines[0]!.positions;
    // It comes back to where it started.
    const all = Array.from(p);
    expect(all.slice(0, 3)).toEqual(all.slice(-3));
  });

  it("skips the segments on a tile's edge, and cuts the lines there", () => {
    const lines = fillOutlines([clipped], { tile, row: 7 });
    // One open line round the rest of the ring: from the edge, to the edge.
    expect(lines).toHaveLength(1);
    expect(lines[0]!.cutStart).toBe(true);
    expect(lines[0]!.cutEnd).toBe(true);
    expect(lines[0]!.row).toBe(7);
    // No vertex of it is on the east edge's middle: (1, 0.4) to (1, 0.8) is
    // left out, so no point between them (the line's own ends are on it).
    const p = lines[0]!.positions;
    let onEdge = 0;
    for (let v = 0; v < p.length / 3; v++) {
      const [lon, lat] = geodetic([p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!]);
      if (Math.abs(lon - 1) < 1e-6 && lat > 0.41 && lat < 0.79) {
        onEdge++;
      }
    }
    expect(onEdge).toBe(0);
    // Without the tile the same ring is one closed line.
    const whole = fillOutlines([clipped]);
    expect(whole).toHaveLength(1);
    expect(whole[0]!.cutStart).toBeUndefined();
    expect(whole[0]!.positions.length).toBeGreaterThan(
      lines[0]!.positions.length,
    );
  });

  it("splits where two stretches lie on edges", () => {
    // A ring along two edges of its tile: the south and the east.
    const corner = ring(
      [0, 0],
      [1, 0],
      [1, 0.5],
      [0.5, 0.5],
      [0.4, 0.3],
      [0, 0.2],
    );
    const lines = fillOutlines([corner], { tile });
    // The south edge (0,0)-(1,0) and the east edge (1,0)-(1,0.5) are left
    // out; the west edge (0,0.2)-(0,0) too, so one line remains between.
    expect(lines.length).toBeGreaterThanOrEqual(1);
    for (const line of lines) {
      expect(line.cutStart).toBe(true);
      expect(line.cutEnd).toBe(true);
    }
  });

  it("is subdivided to the chord tolerance", () => {
    const coarse = fillOutlines([rectangle(0, 0, 20, 20)], {
      chordTolerance: 1e6,
    });
    const fine = fillOutlines([rectangle(0, 0, 20, 20)], {
      chordTolerance: 100,
    });
    expect(fine[0]!.positions.length).toBeGreaterThan(
      coarse[0]!.positions.length * 5,
    );
  });
});

describe("a ring a tile clipped", () => {
  // No recorded MVT tile is in the repository, and its decoder is CS-557's.
  // This is a polygon as an MVT tile holds one at z4/x8/y5: in the tile's
  // 4096-unit grid (y down), clipped to the tile's own extent, so two of its
  // sides lie exactly on the tile's edges (x = 4096 and y = 0 here) and its
  // other vertices are inside. Converted to longitude and latitude by the
  // Web Mercator tiling the tile is addressed by.
  const Z = 4;
  const X = 8;
  const Y = 5;
  const EXTENT = 4096;
  const lonOf = (x: number) => ((X + x / EXTENT) / 2 ** Z) * 360 - 180;
  const latOf = (y: number) => {
    const n = Math.PI - (2 * Math.PI * (Y + y / EXTENT)) / 2 ** Z;
    return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
  };
  const tileRing: Array<[number, number]> = [
    [1200, 0],
    [4096, 0],
    [4096, 2600],
    [3000, 3300],
    [1900, 2800],
    [600, 1700],
  ];
  const lonLat = tileRing.map(([x, y]): [number, number] => [
    lonOf(x),
    latOf(y),
  ]);
  const tile = {
    west: lonOf(0),
    east: lonOf(EXTENT),
    north: latOf(0),
    south: latOf(EXTENT),
  };

  it("fills inside the tile and draws no outline along its edges", () => {
    const mesh = triangulatePolygon([ring(...lonLat)]);
    expect(mesh.indices.length).toBeGreaterThan(0);
    for (let v = 0; v < mesh.positions.length / 3; v++) {
      const [lon, lat] = geodetic([
        mesh.positions[v * 3]!,
        mesh.positions[v * 3 + 1]!,
        mesh.positions[v * 3 + 2]!,
      ]);
      expect(lon).toBeGreaterThanOrEqual(tile.west - 1e-9);
      expect(lon).toBeLessThanOrEqual(tile.east + 1e-9);
      expect(lat).toBeLessThanOrEqual(tile.north + 1e-9);
      expect(lat).toBeGreaterThanOrEqual(tile.south - 1e-9);
    }
    const lines = fillOutlines([ring(...lonLat)], {
      tile,
      edgeEpsilon: 1e-9,
    });
    // The ring runs along the tile's north edge (1200, 0) to (4096, 0) and
    // its east edge (4096, 0) to (4096, 2600): one open line remains.
    expect(lines).toHaveLength(1);
    expect(lines[0]!.cutStart).toBe(true);
    expect(lines[0]!.cutEnd).toBe(true);
    const p = lines[0]!.positions;
    for (let v = 0; v < p.length / 3; v++) {
      const [lon, lat] = geodetic([p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!]);
      // Only its two ends touch the edges (the east edge at the top of the
      // run's start, the north edge's end at the run's end).
      const edge =
        Math.abs(lon - tile.east) < 1e-7 || Math.abs(lat - tile.north) < 1e-7;
      if (edge) {
        expect(v === 0 || v === p.length / 3 - 1, `vertex ${v}`).toBe(true);
      }
    }
  });
});

describe("the fill job", () => {
  it("triangulates many polygons, their results side by side", () => {
    const a = rectangle(0, 0, 1, 1);
    const b = rectangle(20, 20, 21, 21);
    const hole = ring([20.3, 20.3], [20.3, 20.6], [20.6, 20.6], [20.6, 20.3]);
    const all = [...a, ...b, ...hole];
    const payload = {
      positions: new Float64Array(all),
      ringOffsets: new Uint32Array([0, 4, 8, 12]),
      polygonOffsets: new Uint32Array([0, 1, 3]),
    };
    const result = triangulateFills(payload);
    expect(result.vertexOffsets).toHaveLength(3);
    expect(result.indexOffsets).toHaveLength(3);
    const first = triangulatePolygon([a]);
    const second = triangulatePolygon([b, hole]);
    expect(result.indexOffsets[1]).toBe(first.indices.length);
    expect(result.indexOffsets[2]).toBe(
      first.indices.length + second.indices.length,
    );
    expect(result.vertexOffsets[2]).toBe(
      (first.positions.length + second.positions.length) / 3,
    );
    // The second polygon's indices count from its own first vertex in the whole.
    const base = result.vertexOffsets[1]!;
    for (let i = result.indexOffsets[1]!; i < result.indexOffsets[2]!; i++) {
      expect(result.indices[i]).toBe(
        second.indices[i - result.indexOffsets[1]!]! + base,
      );
    }
    expect(result.truncated).toHaveLength(0);
  });

  it("names the polygons it left coarse", () => {
    const country = ring(
      [-10, 36],
      [8, 33],
      [30, 38],
      [34, 52],
      [10, 58],
      [-8, 50],
    );
    const result = triangulateFills({
      positions: new Float64Array([...rectangle(0, 0, 1, 1), ...country]),
      ringOffsets: new Uint32Array([0, 4, 10]),
      polygonOffsets: new Uint32Array([0, 1, 2]),
      chordTolerance: 25,
      maxTriangles: 500,
    });
    expect([...result.truncated]).toEqual([1]);
  });

  it("is one of the content worker's job types, and transfers what it returns", () => {
    expect(BUILT_IN_JOB_TYPES.has(FILL_TRIANGULATE_JOB)).toBe(true);
    const result = triangulateFills({
      positions: new Float64Array(rectangle(0, 0, 1, 1)),
      ringOffsets: new Uint32Array([0, 4]),
      polygonOffsets: new Uint32Array([0, 1]),
    });
    expect(fillJobTransfer(result)).toEqual([
      result.positions.buffer,
      result.indices.buffer,
      result.vertexOffsets.buffer,
      result.indexOffsets.buffer,
      result.truncated.buffer,
    ]);
  });
});
