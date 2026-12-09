import {
  BoundingSphere,
  Cartesian3,
  Math as CesiumMath,
  Matrix3,
  OrientedBoundingBox,
  Rectangle,
} from "@cesium/core";
import { Cesium3DTilesetAreaSelection } from "../../index.js";

describe("Scene/Cesium3DTilesetAreaSelection", () => {
  const rectangle = Rectangle.fromDegrees(-75.2, 39.9, -75.1, 40.0);
  const region = { rectangle: rectangle };

  const measure = (tile) => tile.geometricError;

  function createOptions(extra) {
    return {
      area: region,
      measure: measure,
      minimumMeasure: 2.0,
      maximumMeasure: 16.0,
      ...extra,
    };
  }

  it("constructs with default values", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(createOptions());
    expect(areaSelection.area.minimumHeight).toBe(-1000.0);
    expect(areaSelection.area.maximumHeight).toBe(10000.0);
    expect(areaSelection.show).toBe(true);
  });

  it("constructs with options", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(
      createOptions({
        area: {
          rectangle: rectangle,
          minimumHeight: 100.0,
          maximumHeight: 200.0,
        },
        show: false,
      }),
    );
    expect(areaSelection.area.minimumHeight).toBe(100.0);
    expect(areaSelection.area.maximumHeight).toBe(200.0);
    expect(areaSelection.show).toBe(false);
  });

  it("stores the measure and range", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(createOptions());
    expect(areaSelection.measure).toBe(measure);
    expect(areaSelection.minimumMeasure).toBe(2.0);
    expect(areaSelection.maximumMeasure).toBe(16.0);
  });

  it("sets show", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(createOptions());
    areaSelection.show = false;
    expect(areaSelection.show).toBe(false);
    areaSelection.show = true;
    expect(areaSelection.show).toBe(true);
  });

  it("stores a copy of the region", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(createOptions());
    const area = areaSelection.area;
    expect(area).not.toBe(region);
    expect(area.rectangle).toEqual(rectangle);
    expect(area.rectangle).not.toBe(rectangle);
  });

  it("keeps a minimum height of 0", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(
      createOptions({
        area: { rectangle: rectangle, minimumHeight: 0.0, maximumHeight: 0.0 },
      }),
    );
    expect(areaSelection.area.minimumHeight).toBe(0.0);
    expect(areaSelection.area.maximumHeight).toBe(0.0);
  });

  it("throws without area", () => {
    expect(() => new Cesium3DTilesetAreaSelection()).toThrowDeveloperError();
  });

  it("throws with an unsupported area type", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ area: new Cartesian3() }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws with a Rectangle that is not in a region", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(createOptions({ area: rectangle })),
    ).toThrowDeveloperError();
  });

  it("throws with a region without a rectangle", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ area: { minimumHeight: 0.0, maximumHeight: 100.0 } }),
        ),
    ).toThrowDeveloperError();
  });

  it("accepts an OrientedBoundingBox", () => {
    const obb = new OrientedBoundingBox(
      Cartesian3.ZERO,
      Matrix3.fromScale(new Cartesian3(10.0, 20.0, 30.0)),
    );
    const areaSelection = new Cesium3DTilesetAreaSelection(
      createOptions({ area: obb }),
    );
    expect(areaSelection.area).toEqual(obb);
    expect(areaSelection.area).not.toBe(obb);
  });

  it("accepts a BoundingSphere", () => {
    const sphere = new BoundingSphere(Cartesian3.ZERO, 10.0);
    const areaSelection = new Cesium3DTilesetAreaSelection(
      createOptions({ area: sphere }),
    );
    expect(areaSelection.area).toEqual(sphere);
    expect(areaSelection.area).not.toBe(sphere);
  });

  describe("intersects", () => {
    // An axis-aligned box with the given half lengths
    function createBox(center, halfLengths) {
      return new OrientedBoundingBox(center, Matrix3.fromScale(halfLengths));
    }

    // A box rotated 45 degrees around z, so its corners point along x and y
    function createRotatedBox(center, halfLength) {
      const halfAxes = Matrix3.multiplyByScalar(
        Matrix3.fromRotationZ(CesiumMath.PI_OVER_FOUR),
        halfLength,
        new Matrix3(),
      );
      return new OrientedBoundingBox(center, halfAxes);
    }

    function createAreaSelection(area) {
      return new Cesium3DTilesetAreaSelection(createOptions({ area: area }));
    }

    it("tests a sphere tile against a sphere area by distance", () => {
      const areaSelection = createAreaSelection(
        new BoundingSphere(Cartesian3.ZERO, 10.0),
      );

      const inside = new BoundingSphere(Cartesian3.ZERO, 1.0);
      const crossing = new BoundingSphere(new Cartesian3(10.0, 0.0, 0.0), 1.0);
      const outside = new BoundingSphere(new Cartesian3(50.0, 0.0, 0.0), 1.0);
      // Inside the box around the sphere, but outside the sphere
      const inCorner = new BoundingSphere(new Cartesian3(9.0, 9.0, 9.0), 1.0);

      expect(areaSelection._intersects(inside)).toBe(true);
      expect(areaSelection._intersects(crossing)).toBe(true);
      expect(areaSelection._intersects(outside)).toBe(false);
      expect(areaSelection._intersects(inCorner)).toBe(false);
    });

    it("tests a box tile against a sphere area by distance", () => {
      const areaSelection = createAreaSelection(
        new BoundingSphere(Cartesian3.ZERO, 10.0),
      );
      const halfLengths = new Cartesian3(0.5, 0.5, 0.5);

      // The closest points are about 7.8 and 10.6 from the center
      const near = createBox(new Cartesian3(6.0, 6.0, 0.0), halfLengths);
      const inCorner = createBox(new Cartesian3(8.0, 8.0, 0.0), halfLengths);

      expect(areaSelection._intersects(near)).toBe(true);
      expect(areaSelection._intersects(inCorner)).toBe(false);
    });

    it("tests a sphere tile against a box area by distance", () => {
      const areaSelection = createAreaSelection(
        createBox(Cartesian3.ZERO, new Cartesian3(10.0, 20.0, 30.0)),
      );

      const inside = new BoundingSphere(Cartesian3.ZERO, 1.0);
      const crossing = new BoundingSphere(new Cartesian3(0.0, 20.0, 0.0), 1.0);
      const outside = new BoundingSphere(new Cartesian3(25.0, 0.0, 0.0), 1.0);
      const outsideNegative = new BoundingSphere(
        new Cartesian3(-25.0, 0.0, 0.0),
        1.0,
      );
      // Crosses the planes of two faces, but is outside the edge between them
      const pastEdge = new BoundingSphere(new Cartesian3(11.6, 21.6, 0.0), 2.0);

      expect(areaSelection._intersects(inside)).toBe(true);
      expect(areaSelection._intersects(crossing)).toBe(true);
      expect(areaSelection._intersects(outside)).toBe(false);
      expect(areaSelection._intersects(outsideNegative)).toBe(false);
      expect(areaSelection._intersects(pastEdge)).toBe(false);
    });

    it("tests a box tile against a box area by separating axes", () => {
      const areaSelection = createAreaSelection(
        createBox(Cartesian3.ZERO, new Cartesian3(10.0, 10.0, 10.0)),
      );
      const halfLengths = new Cartesian3(1.0, 1.0, 1.0);

      const inside = createBox(Cartesian3.ZERO, halfLengths);
      const crossing = createBox(new Cartesian3(10.5, 0.0, 0.0), halfLengths);
      const outside = createBox(new Cartesian3(12.0, 0.0, 0.0), halfLengths);
      // A corner reaches x = 9.6, past the face at 10
      const rotatedCrossing = createRotatedBox(
        new Cartesian3(11.0, 0.0, 0.0),
        1.0,
      );
      // Crosses the planes of two faces, but stays outside the edge between
      // them: its face toward the origin separates them
      const pastEdge = createRotatedBox(new Cartesian3(12.2, 12.2, 0.0), 2.0);

      expect(areaSelection._intersects(inside)).toBe(true);
      expect(areaSelection._intersects(crossing)).toBe(true);
      expect(areaSelection._intersects(outside)).toBe(false);
      expect(areaSelection._intersects(rotatedCrossing)).toBe(true);
      expect(areaSelection._intersects(pastEdge)).toBe(false);
    });

    it("tests a flat box tile against a box area", () => {
      const areaSelection = createAreaSelection(
        createBox(Cartesian3.ZERO, new Cartesian3(10.0, 10.0, 10.0)),
      );
      const halfLengths = new Cartesian3(2.0, 2.0, 0.0);

      const inside = createBox(new Cartesian3(0.0, 0.0, 5.0), halfLengths);
      const above = createBox(new Cartesian3(0.0, 0.0, 15.0), halfLengths);

      expect(areaSelection._intersects(inside)).toBe(true);
      expect(areaSelection._intersects(above)).toBe(false);
    });

    it("tests the bounding sphere of other tile volumes", () => {
      const areaSelection = createAreaSelection(
        new BoundingSphere(Cartesian3.ZERO, 10.0),
      );
      // Like an S2 cell, whose boundingVolume is neither a box nor a sphere
      const near = {
        boundingVolume: {},
        boundingSphere: new BoundingSphere(new Cartesian3(10.0, 0.0, 0.0), 1.0),
      };
      const far = {
        boundingVolume: {},
        boundingSphere: new BoundingSphere(new Cartesian3(50.0, 0.0, 0.0), 1.0),
      };

      expect(areaSelection._intersects(near)).toBe(true);
      expect(areaSelection._intersects(far)).toBe(false);
    });

    it("tests the volume inside a tile bounding volume", () => {
      const areaSelection = createAreaSelection(
        new BoundingSphere(Cartesian3.ZERO, 10.0),
      );
      const near = {
        boundingVolume: new BoundingSphere(new Cartesian3(10.0, 0.0, 0.0), 1.0),
      };
      const far = {
        boundingVolume: createBox(
          new Cartesian3(50.0, 0.0, 0.0),
          new Cartesian3(1.0, 1.0, 1.0),
        ),
      };

      expect(areaSelection._intersects(near)).toBe(true);
      expect(areaSelection._intersects(far)).toBe(false);
    });

    it("treats a box area with one zero-length axis as a sheet", () => {
      const cases = [
        {
          scale: new Cartesian3(10.0, 20.0, 0.0),
          onSheet: new Cartesian3(5.0, 5.0, 0.0),
          offSheet: new Cartesian3(5.0, 5.0, 5.0),
        },
        {
          scale: new Cartesian3(0.0, 10.0, 20.0),
          onSheet: new Cartesian3(0.0, 5.0, 5.0),
          offSheet: new Cartesian3(5.0, 5.0, 5.0),
        },
        {
          scale: new Cartesian3(10.0, 0.0, 20.0),
          onSheet: new Cartesian3(5.0, 0.0, 5.0),
          offSheet: new Cartesian3(5.0, 5.0, 5.0),
        },
      ];
      for (const testCase of cases) {
        const areaSelection = createAreaSelection(
          createBox(Cartesian3.ZERO, testCase.scale),
        );
        const halfLengths = new Cartesian3(1.0, 1.0, 1.0);

        expect(
          areaSelection._intersects(new BoundingSphere(testCase.onSheet, 1.0)),
        ).toBe(true);
        expect(
          areaSelection._intersects(new BoundingSphere(testCase.offSheet, 1.0)),
        ).toBe(false);
        expect(
          areaSelection._intersects(createBox(testCase.onSheet, halfLengths)),
        ).toBe(true);
        expect(
          areaSelection._intersects(createBox(testCase.offSheet, halfLengths)),
        ).toBe(false);
      }
    });

    it("treats a rotated, moved box area with one zero-length axis as a sheet", () => {
      const center = new Cartesian3(100.0, 200.0, 300.0);
      const rotation = Matrix3.fromRotationX(CesiumMath.PI_OVER_FOUR);
      const halfAxes = Matrix3.multiply(
        rotation,
        Matrix3.fromScale(new Cartesian3(10.0, 20.0, 0.0)),
        new Matrix3(),
      );
      const areaSelection = createAreaSelection(
        new OrientedBoundingBox(center, halfAxes),
      );

      // Turns a point in the box's own frame into a world point
      function toWorld(x, y, z) {
        const rotated = Matrix3.multiplyByVector(
          rotation,
          new Cartesian3(x, y, z),
          new Cartesian3(),
        );
        return Cartesian3.add(center, rotated, new Cartesian3());
      }

      const onSheet = new BoundingSphere(toWorld(5.0, 5.0, 0.0), 1.0);
      const above = new BoundingSphere(toWorld(5.0, 5.0, 5.0), 1.0);
      const below = new BoundingSphere(toWorld(5.0, 5.0, -5.0), 1.0);
      const beside = new BoundingSphere(toWorld(25.0, 5.0, 0.0), 1.0);

      expect(areaSelection._intersects(onSheet)).toBe(true);
      expect(areaSelection._intersects(above)).toBe(false);
      expect(areaSelection._intersects(below)).toBe(false);
      expect(areaSelection._intersects(beside)).toBe(false);
    });
  });

  it("throws with an OrientedBoundingBox with more than one zero-length axis", () => {
    const obb = new OrientedBoundingBox(
      Cartesian3.ZERO,
      Matrix3.fromScale(new Cartesian3(10.0, 0.0, 0.0)),
    );
    expect(
      () => new Cesium3DTilesetAreaSelection(createOptions({ area: obb })),
    ).toThrowDeveloperError();
  });

  it("throws with an OrientedBoundingBox with one zero-length axis and two parallel axes", () => {
    // Columns (10, 0, 0), (5, 0, 0) and (0, 0, 0): the box is a line
    const halfAxes = new Matrix3(10.0, 5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    const obb = new OrientedBoundingBox(Cartesian3.ZERO, halfAxes);
    expect(
      () => new Cesium3DTilesetAreaSelection(createOptions({ area: obb })),
    ).toThrowDeveloperError();
  });

  it("throws when minimumHeight is greater than maximumHeight", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({
            area: {
              rectangle: rectangle,
              minimumHeight: 100.0,
              maximumHeight: 0.0,
            },
          }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws without measure", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(createOptions({ measure: undefined })),
    ).toThrowDeveloperError();
  });

  it("throws when measure is not a function", () => {
    expect(
      () => new Cesium3DTilesetAreaSelection(createOptions({ measure: 5 })),
    ).toThrowDeveloperError();
  });

  it("throws without minimumMeasure", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ minimumMeasure: undefined }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when minimumMeasure is NaN", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ minimumMeasure: NaN }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws without maximumMeasure", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ maximumMeasure: undefined }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when maximumMeasure is NaN", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ maximumMeasure: NaN }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when minimumMeasure is negative", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ minimumMeasure: -1.0 }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when minimumMeasure is infinite", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ minimumMeasure: Infinity, maximumMeasure: Infinity }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when maximumMeasure is less than minimumMeasure", () => {
    expect(
      () =>
        new Cesium3DTilesetAreaSelection(
          createOptions({ minimumMeasure: 16.0, maximumMeasure: 2.0 }),
        ),
    ).toThrowDeveloperError();
  });

  it("accepts an infinite maximumMeasure", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(
      createOptions({ maximumMeasure: Infinity }),
    );
    expect(areaSelection.maximumMeasure).toBe(Infinity);
  });

  it("accepts equal minimumMeasure and maximumMeasure", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(
      createOptions({ minimumMeasure: 8.0, maximumMeasure: 8.0 }),
    );
    expect(areaSelection.minimumMeasure).toBe(8.0);
    expect(areaSelection.maximumMeasure).toBe(8.0);
  });

  it("intersects a region with the default heights", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(createOptions());

    const center = Rectangle.center(rectangle);
    const probeAt = (height) =>
      new BoundingSphere(
        Cartesian3.fromRadians(center.longitude, center.latitude, height),
        1.0,
      );

    expect(areaSelection._intersects(probeAt(0.0))).toBe(true);
    expect(areaSelection._intersects(probeAt(9000.0))).toBe(true);
    expect(areaSelection._intersects(probeAt(11000.0))).toBe(false);
    expect(areaSelection._intersects(probeAt(-2000.0))).toBe(false);
  });

  it("intersects a region with the given heights", () => {
    const areaSelection = new Cesium3DTilesetAreaSelection(
      createOptions({
        area: {
          rectangle: rectangle,
          minimumHeight: 100.0,
          maximumHeight: 200.0,
        },
      }),
    );

    const center = Rectangle.center(rectangle);
    const probeAt = (height) =>
      new BoundingSphere(
        Cartesian3.fromRadians(center.longitude, center.latitude, height),
        1.0,
      );

    expect(areaSelection._intersects(probeAt(150.0))).toBe(true);
    expect(areaSelection._intersects(probeAt(0.0))).toBe(false);
    expect(areaSelection._intersects(probeAt(300.0))).toBe(false);
  });

  describe("fromGeometricError", () => {
    it("creates a fixed level of detail", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromGeometricError({
        area: region,
        geometricError: 4.0,
      });
      expect(areaSelection.minimumMeasure).toBe(4.0);
      expect(areaSelection.maximumMeasure).toBe(4.0);
    });

    it("creates a range", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromGeometricError({
        area: region,
        minimumGeometricError: 2.0,
        maximumGeometricError: 16.0,
      });
      expect(areaSelection.minimumMeasure).toBe(2.0);
      expect(areaSelection.maximumMeasure).toBe(16.0);
    });

    it("passes the other options through", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromGeometricError({
        area: {
          rectangle: rectangle,
          minimumHeight: 100.0,
          maximumHeight: 200.0,
        },
        minimumGeometricError: 2.0,
        maximumGeometricError: 16.0,
        show: false,
      });
      expect(areaSelection.area.minimumHeight).toBe(100.0);
      expect(areaSelection.area.maximumHeight).toBe(200.0);
      expect(areaSelection.show).toBe(false);
    });

    it("uses the tile's geometric error as the measure", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromGeometricError({
        area: region,
        geometricError: 4.0,
      });
      const tile = { geometricError: 5.0 };
      expect(areaSelection.measure(tile, 0)).toBe(5.0);
    });

    it("shares one measure between areas", () => {
      const first = Cesium3DTilesetAreaSelection.fromGeometricError({
        area: region,
        geometricError: 4.0,
      });
      const second = Cesium3DTilesetAreaSelection.fromGeometricError({
        area: region,
        minimumGeometricError: 2.0,
        maximumGeometricError: 16.0,
      });
      expect(first.measure).toBe(second.measure);
    });

    it("throws without a geometric error", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({ area: region }),
      ).toThrowDeveloperError();
    });

    it("throws with both a geometric error and a range", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({
          area: region,
          geometricError: 4.0,
          minimumGeometricError: 2.0,
          maximumGeometricError: 16.0,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the geometric error is not a number", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({
          area: region,
          geometricError: "2",
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the geometric error is negative", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({
          area: region,
          geometricError: -1.0,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when an end of the range is NaN", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({
          area: region,
          minimumGeometricError: NaN,
          maximumGeometricError: 16.0,
        }),
      ).toThrowDeveloperError();
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({
          area: region,
          minimumGeometricError: 2.0,
          maximumGeometricError: NaN,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the minimum geometric error is greater than the maximum", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({
          area: region,
          minimumGeometricError: 16.0,
          maximumGeometricError: 2.0,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with only one end of the range", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromGeometricError({
          area: region,
          minimumGeometricError: 2.0,
        }),
      ).toThrowDeveloperError();
    });
  });

  describe("fromDepth", () => {
    it("creates a fixed level of detail", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromDepth({
        area: region,
        depth: 3,
      });
      expect(areaSelection.minimumMeasure).toBe(0.125);
      expect(areaSelection.maximumMeasure).toBe(0.125);
    });

    it("creates a range with the fine end from the maximum depth", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromDepth({
        area: region,
        minimumDepth: 1,
        maximumDepth: 4,
      });
      expect(areaSelection.minimumMeasure).toBe(0.0625);
      expect(areaSelection.maximumMeasure).toBe(0.5);
    });

    it("maps depth 0 to a measure of 1", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromDepth({
        area: region,
        depth: 0,
      });
      expect(areaSelection.minimumMeasure).toBe(1.0);
      expect(areaSelection.maximumMeasure).toBe(1.0);
    });

    it("passes the other options through", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromDepth({
        area: {
          rectangle: rectangle,
          minimumHeight: 100.0,
          maximumHeight: 200.0,
        },
        minimumDepth: 1,
        maximumDepth: 4,
        show: false,
      });
      expect(areaSelection.area.minimumHeight).toBe(100.0);
      expect(areaSelection.area.maximumHeight).toBe(200.0);
      expect(areaSelection.show).toBe(false);
    });

    it("uses 2 to the power of minus the depth as the measure", () => {
      const areaSelection = Cesium3DTilesetAreaSelection.fromDepth({
        area: region,
        depth: 3,
      });
      const tile = { geometricError: 5.0 };
      expect(areaSelection.measure(tile, 0)).toBe(1.0);
      expect(areaSelection.measure(tile, 3)).toBe(0.125);
    });

    it("shares one measure between areas", () => {
      const first = Cesium3DTilesetAreaSelection.fromDepth({
        area: region,
        depth: 3,
      });
      const second = Cesium3DTilesetAreaSelection.fromDepth({
        area: region,
        minimumDepth: 1,
        maximumDepth: 4,
      });
      expect(first.measure).toBe(second.measure);
    });

    it("throws without a depth", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({ area: region }),
      ).toThrowDeveloperError();
    });

    it("throws with both a depth and a range", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({
          area: region,
          depth: 3,
          minimumDepth: 1,
          maximumDepth: 4,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with only one end of the range", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({
          area: region,
          maximumDepth: 4,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the minimum depth is greater than the maximum depth", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({
          area: region,
          minimumDepth: 4,
          maximumDepth: 1,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with a depth that is not an integer", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({ area: region, depth: 2.5 }),
      ).toThrowDeveloperError();
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({
          area: region,
          minimumDepth: 1,
          maximumDepth: 4.5,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with a negative depth", () => {
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({ area: region, depth: -1 }),
      ).toThrowDeveloperError();
      expect(() =>
        Cesium3DTilesetAreaSelection.fromDepth({
          area: region,
          minimumDepth: -1,
          maximumDepth: 4,
        }),
      ).toThrowDeveloperError();
    });
  });
});
