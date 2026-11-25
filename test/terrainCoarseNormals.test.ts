// East Antarctica drawn as ocean from far out (CS-284). Cesium World Terrain's
// level-0 tile 0/1/0 carries oct vertex normals up to 71 degrees off the
// ellipsoid's up (90th percentile 43 degrees) over a flat ice sheet: they
// describe the 218-vertex mesh, whose triangles span 20 degrees, not the
// surface. Lit by the sun, those normals face away from it, so ice in
// daylight drew without direct sunlight and, under the air, as ocean. Tiles
// that wide take geodetic up for their normals; from level 1 down the data's
// are close to up (levels 1 to 4: within 10 degrees) and are kept.
import { describe, expect, it } from "vitest";
import {
  decodeQuantizedMesh,
  type Rectangle,
} from "../packages/core/src/globe/quantizedMesh.ts";
import { Ellipsoid } from "../packages/core/src/index.ts";

/** A quantized-mesh tile of two triangles over four corners, with oct normals. */
function tile(oct: readonly [number, number]): ArrayBuffer {
  const bytes = new Uint8Array(4096);
  const view = new DataView(bytes.buffer);
  let pos = 0;
  const f64 = (x: number) => {
    view.setFloat64(pos, x, true);
    pos += 8;
  };
  const f32 = (x: number) => {
    view.setFloat32(pos, x, true);
    pos += 4;
  };
  const u16 = (x: number) => {
    view.setUint16(pos, x, true);
    pos += 2;
  };
  const u32 = (x: number) => {
    view.setUint32(pos, x, true);
    pos += 4;
  };
  // Header: center, heights, bounding sphere, horizon occlusion point.
  [0, 0, 0].forEach(f64);
  f32(0);
  f32(0);
  [0, 0, 0, 7e6].forEach(f64);
  [0, 0, 0].forEach(f64);
  // Corners (u, v) = (0, 0), (1, 0), (0, 1), (1, 1) at height 0, zigzag deltas.
  u32(4);
  [0, 65534, 65533, 65534].forEach(u16); // u
  [0, 0, 65534, 0].forEach(u16); // v
  [0, 0, 0, 0].forEach(u16); // height
  // Triangles (0, 1, 2) and (1, 3, 2), high-water-mark coded.
  u32(2);
  [0, 0, 0, 2, 0, 2].forEach(u16);
  // Edges: west, south, east, north.
  for (const edge of [
    [0, 2],
    [0, 1],
    [1, 3],
    [2, 3],
  ]) {
    u32(edge.length);
    edge.forEach(u16);
  }
  // The oct-encoded vertex normals extension: the same normal at each corner.
  bytes[pos] = 1;
  pos += 1;
  u32(8);
  for (let i = 0; i < 4; i++) {
    bytes[pos++] = oct[0];
    bytes[pos++] = oct[1];
  }
  return bytes.buffer.slice(0, pos);
}

/** Oct (128, 255) decodes to (0, 1, 0): along y, a tangent over most of a tile. */
const ALONG_Y = [128, 255] as const;

const LEVEL_0: Rectangle = {
  west: 0,
  south: -Math.PI / 2,
  east: Math.PI,
  north: Math.PI / 2,
};
const LEVEL_1: Rectangle = {
  west: 0,
  south: 0,
  east: Math.PI / 2,
  north: Math.PI / 2,
};

function normalsOf(rect: Rectangle) {
  const { asset, info } = decodeQuantizedMesh(tile(ALONG_Y), rect, 0);
  return { normals: asset.meshes[0]!.normals!, heights: info.heights! };
}

/** The ellipsoid's up at a tile's corner `k` (0..3, south-west first). */
function upAt(rect: Rectangle, k: number): number[] {
  const up = new Float64Array(3);
  Ellipsoid.WGS84.geodeticSurfaceNormalCartographic(
    {
      longitude: k & 1 ? rect.east : rect.west,
      latitude: k & 2 ? rect.north : rect.south,
      height: 0,
    },
    up,
  );
  return Array.from(up);
}

describe("terrain normals on a tile wider than a quadrant", () => {
  it("level 0 (180 degrees wide) takes geodetic up, not the data's normals", () => {
    const { normals } = normalsOf(LEVEL_0);
    for (let k = 0; k < 4; k++) {
      const up = upAt(LEVEL_0, k);
      for (let c = 0; c < 3; c++) {
        expect(normals[k * 3 + c]).toBeCloseTo(up[c]!, 5);
      }
    }
  });

  it("level 0 keeps no oct normals for the tiles upsampled from it", () => {
    expect(normalsOf(LEVEL_0).heights.normals).toBeUndefined();
  });

  it("level 1 (90 degrees wide) keeps the data's normals", () => {
    const { normals, heights } = normalsOf(LEVEL_1);
    for (let k = 0; k < 4; k++) {
      expect(normals[k * 3]).toBeCloseTo(0, 1);
      expect(normals[k * 3 + 1]).toBeCloseTo(1, 1);
      expect(normals[k * 3 + 2]).toBeCloseTo(0, 1);
    }
    expect(heights.normals).toBeDefined();
  });
});
