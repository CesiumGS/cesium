// Tiling schemes (CS-810): the two built-in quadtrees keep the imagery
// compositor's old arithmetic bit for bit (so parity is unchanged), and an
// OGC tile matrix set from a fixture gives a non-XYZ scheme: tiles that
// hang past the world's edge, levels that don't halve their tile counts,
// latitude-first corners.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TilingScheme } from "../packages/core/src/globe/TilingScheme.ts";

const DEG = Math.PI / 180;
const fixture = JSON.parse(
  readFileSync(
    new URL("./fixtures/tileMatrixSets/geographic512.json", import.meta.url),
    "utf8",
  ),
) as unknown;

// The compositor's expressions before CS-810 (GlobeImagery.ts), kept here
// to hold the built-in Web Mercator quadtree to them.
const MAX_LATITUDE = 1.4844222297453324;
function oldMercatorY(latitude: number): number {
  const lat = Math.min(Math.max(latitude, -MAX_LATITUDE), MAX_LATITUDE);
  const s = Math.sin(lat);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}
function oldLevel(tileSize: number, latitude: number, error: number): number {
  const levelZeroSpacing =
    (6378137 * 2 * Math.PI * Math.cos(latitude)) / tileSize;
  return Math.round(Math.log2(levelZeroSpacing / error));
}

/** A fixed sequence in [0, 1), so a failure reproduces. */
function* samples(count: number): Generator<number> {
  let seed = 12345;
  for (let i = 0; i < count; i++) {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    yield seed / 2 ** 31;
  }
}

describe("the built-in quadtrees", () => {
  it("Web Mercator's column, row, extent and level match the old arithmetic exactly", () => {
    const scheme = TilingScheme.webMercator;
    const values = [...samples(600)];
    for (let i = 0; i < values.length; i += 3) {
      const level = Math.floor(values[i]! * 22);
      const n = 2 ** level;
      const longitude = (values[i + 1]! * 2 - 1) * Math.PI;
      const latitude = (values[i + 2]! * 2 - 1) * (Math.PI / 2);
      const x = Math.floor(values[i + 1]! * n);
      expect(scheme.column(longitude, level)).toBe(
        ((longitude + Math.PI) / (2 * Math.PI)) * n,
      );
      expect(scheme.row(latitude, level)).toBe(oldMercatorY(latitude) * n);
      expect(scheme.tileWest(x, level)).toBe((x / n) * 2 * Math.PI - Math.PI);
      expect(scheme.tileWidth(level)).toBe((2 * Math.PI) / n);
      const error = 10 ** (values[i]! * 6);
      expect(scheme.levelFor(error, latitude, 256)).toBe(
        oldLevel(256, latitude, error),
      );
    }
  });

  it("the geographic quadtree has two tiles at level 0 and halves them", () => {
    const scheme = TilingScheme.geographic;
    expect([scheme.columns(0), scheme.rows(0)]).toEqual([2, 1]);
    expect([scheme.columns(3), scheme.rows(3)]).toEqual([16, 8]);
    const r = scheme.tileRectangle(1, 0, 0);
    expect(r.west).toBeCloseTo(0, 15);
    expect(r.east).toBeCloseTo(Math.PI, 15);
    expect(r.north).toBeCloseTo(Math.PI / 2, 15);
    expect(r.south).toBeCloseTo(-Math.PI / 2, 15);
    expect(scheme.parent(5, 3, 3)).toEqual([2, 1]);
    // A tile's bounding box in degrees, longitude first.
    const b = scheme.tileBounds(3, 1, 2);
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(9))).toEqual([
      -45, 0, 0, 45,
    ]);
  });

  it("Web Mercator's bounding boxes are in meters", () => {
    const b = TilingScheme.webMercator.tileBounds(0, 0, 1);
    expect(b.minX).toBeCloseTo(-20037508.342789244, 6);
    expect(b.maxY).toBeCloseTo(20037508.342789244, 6);
    expect(b.maxX).toBeCloseTo(0, 6);
    expect(b.minY).toBeCloseTo(0, 6);
  });
});

describe("a tile matrix set (WMTS, OGC API Tiles)", () => {
  const scheme = TilingScheme.fromTileMatrixSet(fixture);

  it("reads its matrices, with EPSG:4326's corners latitude first", () => {
    expect(scheme.projection).toBe("geographic");
    expect(scheme.quadtree).toBe(false);
    expect(scheme.levels).toBe(4);
    const m = scheme.matrix(1);
    expect(m.id).toBe("g1");
    expect([m.columns, m.rows]).toEqual([3, 2]);
    expect(m.west).toBeCloseTo(-Math.PI, 15);
    expect(m.north).toBeCloseTo(Math.PI / 2, 15);
    expect(m.tileWidth).toBeCloseTo(144 * DEG, 15);
    expect(m.pixelWidth).toBe(512);
  });

  it("gives tiles that hang past the world's edge their true extent", () => {
    // Level 0's two 288° tiles: the second starts at 108° east and runs on
    // past the antimeridian; its south edge is clamped to the pole.
    const r = scheme.tileRectangle(1, 0, 0);
    expect(r.west).toBeCloseTo(108 * DEG, 12);
    expect(r.east).toBeCloseTo(396 * DEG, 12);
    expect(r.south).toBe(-Math.PI / 2);
    const b = scheme.tileBounds(2, 1, 2);
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(9))).toEqual([
      -36, -54, 36, 18,
    ]);
  });

  it("finds the tiles over a rectangle within its matrix, and a tile's parent", () => {
    // 10° to 50° east, 20° to 30° north, at level 3 (36° tiles).
    const range = scheme.tileRange(
      { west: 10 * DEG, east: 50 * DEG, south: 20 * DEG, north: 30 * DEG },
      3,
    );
    expect(range).toEqual([5, 6, 1, 1]);
    // Level 2's 72° tiles don't halve level 3's: the parent holds the center.
    expect(scheme.parent(6, 1, 3)).toEqual([3, 0]);
    expect(scheme.parent(0, 4, 3)).toEqual([0, 2]);
    // Its last row reaches past the south pole.
    expect(
      scheme.tileRange({ west: 0, east: 0.1, south: -1.5, north: -1.4 }, 2),
    ).toEqual([2, 2, 2, 2]);
  });

  it("chooses the level whose texels best match the spacing, by its own pixel width", () => {
    // Level 2: 0.140625° a texel, 15.65 km at the equator.
    const texel = 0.140625 * DEG * 6378137;
    expect(scheme.levelFor(texel, 0, 256)).toBe(2);
    expect(scheme.levelFor(texel * 1.3, 0, 256)).toBe(2);
    expect(scheme.levelFor(texel / 1.5, 0, 256)).toBe(3);
    expect(scheme.levelFor(texel * 100, 0, 256)).toBe(0);
  });

  it("reads 1.0's encoding: Web Mercator from a scale denominator", () => {
    const set = TilingScheme.fromTileMatrixSet({
      identifier: "GoogleMapsCompatible",
      supportedCRS: "urn:ogc:def:crs:EPSG::3857",
      tileMatrix: [
        {
          identifier: "1",
          scaleDenominator: 279541132.0143589,
          topLeftCorner: [-20037508.3427892, 20037508.3427892],
          tileWidth: 256,
          tileHeight: 256,
          matrixWidth: 2,
          matrixHeight: 2,
        },
      ],
    });
    expect(set.projection).toBe("webMercator");
    const m = set.matrix(0);
    expect(m.tileWidth).toBeCloseTo(Math.PI, 6);
    expect(m.north).toBeCloseTo(Math.PI, 6);
    expect(set.row(0, 0)).toBeCloseTo(1, 6);
  });

  it("reads 1.0's encoding: geographic from a scale denominator, at OGC's 111,319.49 m a degree", () => {
    const set = TilingScheme.fromTileMatrixSet({
      identifier: "WorldCRS84Quad",
      supportedCRS: "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
      tileMatrix: [
        {
          identifier: "0",
          scaleDenominator: 279541132.0143589,
          topLeftCorner: [-180, 90],
          tileWidth: 256,
          tileHeight: 256,
          matrixWidth: 2,
          matrixHeight: 1,
        },
      ],
    });
    expect(set.projection).toBe("geographic");
    // 0.703125° a pixel: two 180° tiles.
    expect(set.matrix(0).tileWidth).toBeCloseTo(Math.PI, 9);
    expect(set.matrix(0).north).toBeCloseTo(Math.PI / 2, 12);
    expect(set.tileRectangle(1, 0, 0).east).toBeCloseTo(Math.PI, 9);
  });

  it("refuses what the compositor can't map, saying why", () => {
    expect(() =>
      TilingScheme.fromTileMatrixSet({
        id: "UTM31",
        crs: "http://www.opengis.net/def/crs/EPSG/0/32631",
        tileMatrices: [],
      }),
    ).toThrow(/EPSG\/0\/32631 is not Web Mercator or geographic/);
    expect(() =>
      TilingScheme.fromTileMatrixSet({
        id: "x",
        crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
        tileMatrices: [
          {
            id: "0",
            cellSize: 1,
            cornerOfOrigin: "bottomLeft",
            pointOfOrigin: [-180, -90],
            matrixWidth: 1,
            matrixHeight: 1,
          },
        ],
      }),
    ).toThrow(/bottomLeft is not supported/);
    expect(() => scheme.matrix(4)).toThrow(RangeError);
    // Longitudes aren't wrapped: a set centered on the Pacific is refused.
    expect(() =>
      TilingScheme.fromTileMatrixSet({
        id: "Pacific",
        crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
        tileMatrices: [
          {
            id: "0",
            cellSize: 1.40625,
            pointOfOrigin: [0, 90],
            tileWidth: 256,
            matrixWidth: 1,
            matrixHeight: 1,
          },
        ],
      }),
    ).toThrow(/origin is at 0° longitude; only sets that start at 180° west/);
  });
});
