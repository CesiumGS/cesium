// NOAA's tidal surfaces, the engine's reading of them (CS-1745): GTX grids,
// their interpolation, the choice of region, and the operation that adds a
// tidal datum to a NAVD88 height. The grids are made here, not NOAA's.
import { describe, expect, it } from "vitest";
import type { RecordedOperation } from "../packages/crs/src/engineering/crs.ts";
import {
  TIDAL_VERTICAL_CRS,
  notesWithin,
  parseGtx,
  sampleGtx,
  tidalDatumOf,
  tidalOperation,
  tidalSurfaces,
  type GtxGrid,
  type TidalRegionSurfaces,
} from "../packages/crs/src/engineering/tidal.ts";
import { gtxBytes } from "./tidalFixture.ts";

/** 11 by 11 values, 0.1° apart, from 40°N and 74°W (286°E). */
const extent = {
  south: 40,
  west: 286,
  dLat: 0.1,
  dLon: 0.1,
  rows: 11,
  cols: 11,
} as const;

/** A field that is linear in row and column: bilinear interpolation is exact on it. */
const linear =
  (a: number, perRow: number, perCol: number) => (row: number, col: number) =>
    a + perRow * row + perCol * col;

const grid = (at: (row: number, col: number) => number | undefined): GtxGrid =>
  parseGtx(gtxBytes({ ...extent, at }));

describe("tidal datums' vertical CRSs", () => {
  it("names the four EPSG codes NOAA's datums have", () => {
    expect(TIDAL_VERTICAL_CRS).toEqual({
      5866: "MLLW",
      5867: "MLW",
      5868: "MHW",
      5869: "MHHW",
    });
    expect(tidalDatumOf(5866)).toBe("MLLW");
    expect(tidalDatumOf(5703)).toBeUndefined();
    expect(tidalDatumOf(undefined)).toBeUndefined();
  });
});

describe("parseGtx", () => {
  it("reads the header and the heights, null as NaN", () => {
    const g = grid((row, col) =>
      row === 0 && col === 0 ? undefined : row + col / 10,
    );
    expect(g).toMatchObject({ south: 40, west: 286, rows: 11, cols: 11 });
    expect(g.dLat).toBeCloseTo(0.1, 12);
    expect(g.values).toHaveLength(121);
    expect(g.values[0]).toBeNaN();
    expect(g.values[1]).toBeCloseTo(0.1, 6);
    expect(g.values[11]).toBeCloseTo(1, 6);
  });

  it("ignores bytes past the heights, as NOAA's files have some", () => {
    const bytes = gtxBytes({ ...extent, at: () => 1 });
    const longer = new Uint8Array(bytes.length + 4);
    longer.set(bytes);
    expect(parseGtx(longer).values).toHaveLength(121);
  });

  it("refuses a file that isn't a binary grid, and says why", () => {
    expect(() => parseGtx(new Uint8Array(10))).toThrow(
      /fewer than its 40-byte header/,
    );
    const ascii = new TextEncoder().encode(
      "42.25 276.75 0.05 0.025 11 12\n1.0\n2.0\n".padEnd(200, " "),
    );
    expect(() => parseGtx(ascii)).toThrow(/ASCII grid, which isn't read/);
    const cut = gtxBytes({ ...extent, at: () => 1 }).subarray(0, 100);
    expect(() => parseGtx(cut)).toThrow(
      /fewer than 524 for 11 rows by 11 columns/,
    );
    const huge = gtxBytes({ ...extent, at: () => 1 });
    new DataView(huge.buffer).setInt32(32, 2_000_000_000);
    expect(() => parseGtx(huge)).toThrow(/header isn't a binary VDatum grid's/);
  });
});

describe("sampleGtx", () => {
  const g = grid(linear(1, 0.5, 0.25));

  it("is exact at a grid point and on a linear field between them", () => {
    expect(sampleGtx(g, -74, 40)).toBeCloseTo(1, 6);
    // Row 3, column 4 is 0.3° N and 0.4° E of the corner.
    expect(sampleGtx(g, -73.6, 40.3)).toBeCloseTo(1 + 0.5 * 3 + 0.25 * 4, 5);
    // Between rows and columns.
    expect(sampleGtx(g, -73.625, 40.35)).toBeCloseTo(
      1 + 0.5 * 3.5 + 0.25 * 3.75,
      5,
    );
  });

  it("takes a longitude east of Greenwich in any turn, and the far edges", () => {
    expect(sampleGtx(g, 286.4, 40.3)).toBeCloseTo(
      sampleGtx(g, -73.6, 40.3)!,
      9,
    );
    expect(sampleGtx(g, -73.6 - 360, 40.3)).toBeCloseTo(
      sampleGtx(g, -73.6, 40.3)!,
      9,
    );
    expect(sampleGtx(g, -73, 41)).toBeCloseTo(1 + 0.5 * 10 + 0.25 * 10, 5);
  });

  it("has nothing outside the grid or for a non-finite position", () => {
    expect(sampleGtx(g, -74.01, 40.5)).toBeUndefined();
    expect(sampleGtx(g, -72.99, 40.5)).toBeUndefined();
    expect(sampleGtx(g, -73.5, 39.99)).toBeUndefined();
    expect(sampleGtx(g, -73.5, 41.01)).toBeUndefined();
    expect(sampleGtx(g, NaN, 40.5)).toBeUndefined();
  });

  it("weights the corners it has by inverse distance when one is null, and has nothing when all are", () => {
    // The corner at row 3, column 4 is null; the point is a quarter in from the other corner.
    const holed = grid((row, col) => (row === 3 && col === 4 ? undefined : 10));
    expect(sampleGtx(holed, -73.6 + 0.01, 40.3 + 0.01)).toBeCloseTo(10, 6);
    const varied = grid((row, col) =>
      row === 3 && col === 4 ? undefined : row === 3 ? 10 : 20,
    );
    const v = sampleGtx(varied, -73.6 + 0.02, 40.3 + 0.02)!;
    expect(v).toBeGreaterThan(10);
    expect(v).toBeLessThan(20);
    const empty = grid(() => undefined);
    expect(sampleGtx(empty, -73.5, 40.5)).toBeUndefined();
  });

  it("returns the value at a corner that is exactly where the point is, even beside nulls", () => {
    const holed = grid((row, col) => (row === 3 && col === 4 ? 7 : undefined));
    expect(sampleGtx(holed, -73.6, 40.3)).toBe(7);
  });
});

/** A region with a sea-surface topography, MLLW and MHW linear in row and column. */
function region(
  name: string,
  over: Partial<TidalRegionSurfaces> & {
    cell?: number;
    west?: number;
    south?: number;
    sigma?: number;
  } = {},
): TidalRegionSurfaces {
  const cell = over.cell ?? 0.1;
  const rows = Math.round(1 / cell) + 1;
  const make = (at: (row: number, col: number) => number | undefined) =>
    parseGtx(
      gtxBytes({
        south: over.south ?? 40,
        west: over.west ?? 286,
        dLat: cell,
        dLon: cell,
        rows,
        cols: rows,
        at,
      }),
    );
  return {
    name,
    sigma: over.sigma ?? 0.09,
    tss: over.tss ?? make(() => 0.1),
    datums: over.datums ?? {
      MLLW: make(() => -0.8),
      MHW: make(() => 0.6),
    },
    ...(over.note !== undefined && { note: over.note }),
  };
}

describe("tidalSurfaces", () => {
  it("is tss minus the datum, from the region that has both", () => {
    const set = tidalSurfaces([region("A")]);
    const mllw = set.at(-73.5, 40.5, "MLLW")!;
    expect(mllw.offset).toBeCloseTo(0.1 + 0.8, 6);
    expect(mllw).toMatchObject({ region: "A", sigma: 0.09 });
    expect(set.at(-73.5, 40.5, "MHW")!.offset).toBeCloseTo(0.1 - 0.6, 6);
    // A datum the region doesn't have, and a place it doesn't cover.
    expect(set.at(-73.5, 40.5, "MHHW")).toBeUndefined();
    expect(set.at(-70, 40.5, "MLLW")).toBeUndefined();
    expect(set.credit).toMatch(/NOAA\/NOS VDatum/);
  });

  it("has nothing where the tidal grid or the sea-surface grid has none", () => {
    const set = tidalSurfaces([
      region("A", {
        tss: grid((row) => (row >= 4 && row <= 6 ? undefined : 0.1)),
      }),
    ]);
    expect(set.at(-73.5, 40.5, "MLLW")).toBeUndefined();
    expect(set.at(-73.5, 40.2, "MLLW")).toBeDefined();
  });

  it("takes the finer region where two overlap, then the lower uncertainty, then the name", () => {
    const coarse = region("Coarse", {
      sigma: 0.05,
      datums: { MLLW: parseGtx(gtxBytes({ ...extent, at: () => -1 })) },
    });
    const fine = region("Fine", {
      cell: 0.05,
      west: 286.2,
      south: 40.2,
      sigma: 0.15,
      datums: {
        MLLW: parseGtx(
          gtxBytes({
            south: 40.2,
            west: 286.2,
            dLat: 0.05,
            dLon: 0.05,
            rows: 21,
            cols: 21,
            at: () => -0.5,
          }),
        ),
      },
    });
    const set = tidalSurfaces([coarse, fine]);
    // Inside both, the finer wins though its uncertainty is larger.
    expect(set.at(-73.5, 40.5, "MLLW")).toMatchObject({
      region: "Fine",
      sigma: 0.15,
    });
    // Outside the fine one, the coarse one.
    expect(set.at(-73.9, 40.9, "MLLW")).toMatchObject({ region: "Coarse" });
    // Same cell: the lower uncertainty, then the name.
    const twin = (name: string, sigma: number) => region(name, { sigma });
    expect(
      tidalSurfaces([twin("B", 0.09), twin("A", 0.09)]).at(-73.5, 40.5, "MLLW")!
        .region,
    ).toBe("A");
    expect(
      tidalSurfaces([twin("A", 0.09), twin("B", 0.05)]).at(-73.5, 40.5, "MLLW")!
        .region,
    ).toBe("B");
  });

  it("carries a region's note", () => {
    const set = tidalSurfaces([
      region("A", { note: "NOAA says: higher near Bath" }),
    ]);
    expect(set.at(-73.5, 40.5, "MLLW")!.note).toBe(
      "NOAA says: higher near Bath",
    );
  });

  it("gives the largest uncertainty of the regions that have the datum within an area", () => {
    const set = tidalSurfaces([
      region("A", { sigma: 0.09 }),
      region("B", { sigma: 0.17, west: 290, south: 30 }),
    ]);
    expect(set.sigmaWithin("MLLW")).toBe(0.17);
    expect(
      set.sigmaWithin("MLLW", {
        west: -73.8,
        south: 40.1,
        east: -73.2,
        north: 40.9,
      }),
    ).toBe(0.09);
    // Across 180° the box's west is east of its east: a region at 179.5°E to 180.5°E meets it.
    const dateLine = region("C", { sigma: 0.12, west: 179.5 });
    const across = tidalSurfaces([region("A", { sigma: 0.09 }), dateLine]);
    expect(
      across.sigmaWithin("MLLW", {
        west: 179.8,
        south: 40.1,
        east: -179.8,
        north: 40.9,
      }),
    ).toBe(0.12);
    expect(
      set.sigmaWithin("MLLW", { west: 10, south: 40.1, east: 12, north: 40.9 }),
    ).toBeUndefined();
    expect(
      set.sigmaWithin("MLLW", {
        west: -73.8,
        south: 50,
        east: -73.2,
        north: 51,
      }),
    ).toBeUndefined();
    expect(set.sigmaWithin("MHHW")).toBeUndefined();
  });

  it("refuses no regions, a repeated name and a sigma that isn't a positive number", () => {
    expect(() => tidalSurfaces([])).toThrow(/no regions/);
    expect(() => tidalSurfaces([region("A"), region("A")])).toThrow(
      /given twice/,
    );
    expect(() => tidalSurfaces([region("A", { sigma: 0 })])).toThrow(
      /sigma must be a positive/,
    );
    expect(() => tidalSurfaces([region("A", { sigma: NaN })])).toThrow(
      /sigma must be a positive/,
    );
  });
});

/**
 * A stand-in for PROJ's operation for the CRS with NAVD88 height: a grid
 * 100 m per 0.01°, from 74°W and 40°N, with a geoid height of -30 m.
 */
const base: RecordedOperation = {
  pipeline: "fixture",
  description: "fixture pipeline",
  accuracy: 0.015,
  grids: ["fixture.tif"],
  optionalGrids: [],
  missingOptionalGrids: [],
  ballpark: false,
  betterCandidates: [],
  forward(xyz, out = new Float64Array(3)) {
    out[0] = -74 + xyz[0]! / 10_000;
    out[1] = 40 + xyz[1]! / 10_000;
    out[2] = (xyz[2] ?? 0) - 30;
    return out;
  },
  inverse(xyz, out = new Float64Array(3)) {
    out[0] = (xyz[0]! + 74) * 10_000;
    out[1] = (xyz[1]! - 40) * 10_000;
    out[2] = xyz[2]! + 30;
    return out;
  },
};

describe("tidalOperation", () => {
  const set = tidalSurfaces([region("A")]);
  const op = tidalOperation(base, set, "MLLW", 0.094);

  it("puts the datum's own level at NAVD88 height minus tss plus the datum", () => {
    // At MLLW (height 0) the NAVD88 height is -(tss - mllw) = -0.9 m,
    // so the ellipsoidal height is that plus the geoid's -30 m.
    const there = op.forward([5000, 5000, 0]);
    expect(there[0]).toBeCloseTo(-73.5, 9);
    expect(there[1]).toBeCloseTo(40.5, 9);
    expect(there[2]).toBeCloseTo(-30 - 0.9, 6);
    // A meter above MLLW is a meter higher.
    expect(op.forward([5000, 5000, 1])[2]).toBeCloseTo(-30 - 0.9 + 1, 6);
    // MHW sits 0.5 m below NAVD88 here (0.1 - 0.6), so its own zero is 0.5 m higher.
    const mhw = tidalOperation(base, set, "MHW", 0.09).forward([5000, 5000, 0]);
    expect(mhw[2]).toBeCloseTo(-30 + 0.5, 6);
  });

  it("inverts to what went in", () => {
    for (const xyz of [
      [5000, 5000, 0],
      [1234.5, 8765.4, -3.25],
      [9000, 100, 12],
    ]) {
      const back = op.inverse(op.forward(xyz));
      for (let i = 0; i < 3; i++) {
        expect(back[i]).toBeCloseTo(xyz[i]!, 6);
      }
    }
  });

  it("states PROJ's accuracy and NOAA's together, and says what it did", () => {
    // PROJ's 0.015 m and NOAA's 0.094 m, as the root of the sum of squares.
    expect(op.accuracy).toBeCloseTo(Math.hypot(0.015, 0.094), 12);
    expect(op.ballpark).toBe(false);
    expect(op.grids).toEqual(["fixture.tif"]);
    expect(op.description).toMatch(
      /fixture pipeline, then MLLW from NOAA's VDatum surfaces/,
    );
    expect(op.description).toMatch(/0\.094 m, 1σ/);
  });

  it("states no accuracy, and says why, when PROJ states none", () => {
    const unstated = tidalOperation(
      { ...base, accuracy: undefined },
      set,
      "MLLW",
      0.094,
    );
    expect(unstated.accuracy).toBeUndefined();
    expect(unstated.accuracyNote).toMatch(
      /PROJ states no accuracy for the NAVD88 height's operation/,
    );
    expect(op.accuracyNote).toBeUndefined();
  });

  it("keeps PROJ's own note, and says when PROJ's operation is a ballpark", () => {
    const epochless = tidalOperation(
      { ...base, accuracy: undefined, accuracyNote: "no coordinate epoch" },
      set,
      "MLLW",
      0.094,
    );
    expect(epochless.accuracyNote).toMatch(
      /NAVD88 height's operation \(no coordinate epoch\), so NOAA's 0\.094 m alone/,
    );
    expect(epochless.accuracyNote).not.toMatch(/ballpark/);
    const ballpark = tidalOperation(
      { ...base, accuracy: undefined, ballpark: true },
      set,
      "MLLW",
      0.094,
    );
    expect(ballpark.accuracy).toBeUndefined();
    expect(ballpark.ballpark).toBe(true);
    expect(ballpark.accuracyNote).toMatch(
      /a ballpark that ignores the geoid, so NOAA's 0\.094 m alone/,
    );
  });

  it("writes into the array it reads when out is xyz, as the inverse does", () => {
    for (const xyz of [
      [5000, 5000, 0],
      [1234.5, 8765.4, -3.25],
    ]) {
      const expected = op.forward(xyz);
      const same = Float64Array.from(xyz);
      expect(op.forward(same, same)).toBe(same);
      for (let i = 0; i < 3; i++) {
        expect(same[i]).toBeCloseTo(expected[i]!, 9);
      }
      expect(op.inverse(same, same)).toBe(same);
      for (let i = 0; i < 3; i++) {
        expect(same[i]).toBeCloseTo(xyz[i]!, 6);
      }
    }
  });

  it("lists NOAA's caveats for the regions in the area, in the description and any accuracy note", () => {
    const caveat = "NOAA names an identified error near Bath, Maine.";
    const noted = tidalSurfaces([
      region("A", { note: caveat }),
      region("B", { west: 270, south: 30 }),
    ]);
    const near = { west: -73.9, south: 40.1, east: -73.1, north: 40.9 };
    const far = { west: -89.9, south: 30.1, east: -89.1, north: 30.9 };
    expect(notesWithin(noted, "MLLW", near)).toEqual([`A: ${caveat}`]);
    expect(notesWithin(noted, "MLLW")).toEqual([`A: ${caveat}`]);
    expect(notesWithin(noted, "MLLW", far)).toEqual([]);
    // A region without the datum has no caveat for it.
    expect(notesWithin(noted, "MHHW", near)).toEqual([]);
    const notes = notesWithin(noted, "MLLW", near);
    const withNotes = tidalOperation(base, noted, "MLLW", 0.094, notes);
    expect(withNotes.description).toContain(`NOAA's caveats: A: ${caveat}`);
    expect(withNotes.accuracyNote).toBeUndefined();
    const unstated = tidalOperation(
      { ...base, accuracy: undefined },
      noted,
      "MLLW",
      0.094,
      notes,
    );
    expect(unstated.accuracyNote).toContain(`NOAA's caveats: A: ${caveat}`);
    expect(op.description).not.toContain("caveats");
  });

  it("throws, naming the datum and the place, where no region covers it", () => {
    expect(() => op.forward([50_000, 5000, 0])).toThrow(RangeError);
    expect(() => op.forward([50_000, 5000, 0])).toThrow(
      /MLLW is unavailable at -69°, 40\.5°/,
    );
    expect(() => op.inverse([-60, 40.5, 0])).toThrow(
      /MLLW is unavailable at -60°, 40\.5°/,
    );
  });
});
