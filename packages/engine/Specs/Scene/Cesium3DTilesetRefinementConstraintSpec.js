import {
  BoundingRegion,
  BoundingSphere,
  Cartesian3,
  Math as CesiumMath,
  Matrix3,
  OrientedBoundingBox,
  Rectangle,
} from "@cesium/core";
import { Cesium3DTilesetRefinementConstraint } from "../../index.js";

describe("Scene/Cesium3DTilesetRefinementConstraint", () => {
  const rectangle = Rectangle.fromDegrees(-75.2, 39.9, -75.1, 40.0);
  const region = new BoundingRegion(rectangle, -1000.0, 10000.0);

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
    const constraint = new Cesium3DTilesetRefinementConstraint(createOptions());
    expect(constraint.enabled).toBe(true);
  });

  it("constructs with options", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(
      createOptions({
        area: new BoundingRegion(rectangle, 100.0, 200.0),
        enabled: false,
      }),
    );
    expect(constraint.area.minimumHeight).toBe(100.0);
    expect(constraint.area.maximumHeight).toBe(200.0);
    expect(constraint.enabled).toBe(false);
  });

  it("stores the measure and range", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(createOptions());
    expect(constraint.measure).toBe(measure);
    expect(constraint.minimumMeasure).toBe(2.0);
    expect(constraint.maximumMeasure).toBe(16.0);
  });

  it("sets enabled", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(createOptions());
    constraint.enabled = false;
    expect(constraint.enabled).toBe(false);
    constraint.enabled = true;
    expect(constraint.enabled).toBe(true);
  });

  it("stores a copy of the region", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(createOptions());
    const area = constraint.area;
    expect(area).not.toBe(region);
    expect(area).toEqual(region);
    expect(area.rectangle).not.toBe(region.rectangle);
  });

  it("throws without area", () => {
    expect(
      () => new Cesium3DTilesetRefinementConstraint(),
    ).toThrowDeveloperError();
  });

  it("throws with an unsupported area type", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ area: new Cartesian3() }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws with a Rectangle that is not in a region", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ area: rectangle }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws with a plain object region", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({
            area: {
              rectangle: rectangle,
              minimumHeight: 0.0,
              maximumHeight: 100.0,
            },
          }),
        ),
    ).toThrowDeveloperError();
  });

  it("accepts an OrientedBoundingBox", () => {
    const obb = new OrientedBoundingBox(
      Cartesian3.ZERO,
      Matrix3.fromScale(new Cartesian3(10.0, 20.0, 30.0)),
    );
    const constraint = new Cesium3DTilesetRefinementConstraint(
      createOptions({ area: obb }),
    );
    expect(constraint.area).toEqual(obb);
    expect(constraint.area).not.toBe(obb);
  });

  it("accepts a BoundingSphere", () => {
    const sphere = new BoundingSphere(Cartesian3.ZERO, 10.0);
    const constraint = new Cesium3DTilesetRefinementConstraint(
      createOptions({ area: sphere }),
    );
    expect(constraint.area).toEqual(sphere);
    expect(constraint.area).not.toBe(sphere);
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

    function createConstraint(area) {
      return new Cesium3DTilesetRefinementConstraint(
        createOptions({ area: area }),
      );
    }

    it("tests a sphere tile against a sphere area by distance", () => {
      const constraint = createConstraint(
        new BoundingSphere(Cartesian3.ZERO, 10.0),
      );

      const inside = new BoundingSphere(Cartesian3.ZERO, 1.0);
      const crossing = new BoundingSphere(new Cartesian3(10.0, 0.0, 0.0), 1.0);
      const outside = new BoundingSphere(new Cartesian3(50.0, 0.0, 0.0), 1.0);
      // Inside the box around the sphere, but outside the sphere
      const inCorner = new BoundingSphere(new Cartesian3(9.0, 9.0, 9.0), 1.0);

      expect(constraint._intersects(inside)).toBe(true);
      expect(constraint._intersects(crossing)).toBe(true);
      expect(constraint._intersects(outside)).toBe(false);
      expect(constraint._intersects(inCorner)).toBe(false);
    });

    it("tests a box tile against a sphere area by distance", () => {
      const constraint = createConstraint(
        new BoundingSphere(Cartesian3.ZERO, 10.0),
      );
      const halfLengths = new Cartesian3(0.5, 0.5, 0.5);

      // The closest points are about 7.8 and 10.6 from the center
      const near = createBox(new Cartesian3(6.0, 6.0, 0.0), halfLengths);
      const inCorner = createBox(new Cartesian3(8.0, 8.0, 0.0), halfLengths);

      expect(constraint._intersects(near)).toBe(true);
      expect(constraint._intersects(inCorner)).toBe(false);
    });

    it("tests a sphere tile against a box area by distance", () => {
      const constraint = createConstraint(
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

      expect(constraint._intersects(inside)).toBe(true);
      expect(constraint._intersects(crossing)).toBe(true);
      expect(constraint._intersects(outside)).toBe(false);
      expect(constraint._intersects(outsideNegative)).toBe(false);
      expect(constraint._intersects(pastEdge)).toBe(false);
    });

    it("tests a box tile against a box area by separating axes", () => {
      const constraint = createConstraint(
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

      expect(constraint._intersects(inside)).toBe(true);
      expect(constraint._intersects(crossing)).toBe(true);
      expect(constraint._intersects(outside)).toBe(false);
      expect(constraint._intersects(rotatedCrossing)).toBe(true);
      expect(constraint._intersects(pastEdge)).toBe(false);
    });

    it("tests a flat box tile against a box area", () => {
      const constraint = createConstraint(
        createBox(Cartesian3.ZERO, new Cartesian3(10.0, 10.0, 10.0)),
      );
      const halfLengths = new Cartesian3(2.0, 2.0, 0.0);

      const inside = createBox(new Cartesian3(0.0, 0.0, 5.0), halfLengths);
      const above = createBox(new Cartesian3(0.0, 0.0, 15.0), halfLengths);

      expect(constraint._intersects(inside)).toBe(true);
      expect(constraint._intersects(above)).toBe(false);
    });

    it("tests the bounding sphere of other tile volumes", () => {
      const constraint = createConstraint(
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

      expect(constraint._intersects(near)).toBe(true);
      expect(constraint._intersects(far)).toBe(false);
    });

    it("tests the volume inside a tile bounding volume", () => {
      const constraint = createConstraint(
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

      expect(constraint._intersects(near)).toBe(true);
      expect(constraint._intersects(far)).toBe(false);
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
        const constraint = createConstraint(
          createBox(Cartesian3.ZERO, testCase.scale),
        );
        const halfLengths = new Cartesian3(1.0, 1.0, 1.0);

        expect(
          constraint._intersects(new BoundingSphere(testCase.onSheet, 1.0)),
        ).toBe(true);
        expect(
          constraint._intersects(new BoundingSphere(testCase.offSheet, 1.0)),
        ).toBe(false);
        expect(
          constraint._intersects(createBox(testCase.onSheet, halfLengths)),
        ).toBe(true);
        expect(
          constraint._intersects(createBox(testCase.offSheet, halfLengths)),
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
      const constraint = createConstraint(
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

      expect(constraint._intersects(onSheet)).toBe(true);
      expect(constraint._intersects(above)).toBe(false);
      expect(constraint._intersects(below)).toBe(false);
      expect(constraint._intersects(beside)).toBe(false);
    });
  });

  it("throws with an OrientedBoundingBox with more than one zero-length axis", () => {
    const obb = new OrientedBoundingBox(
      Cartesian3.ZERO,
      Matrix3.fromScale(new Cartesian3(10.0, 0.0, 0.0)),
    );
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(createOptions({ area: obb })),
    ).toThrowDeveloperError();
  });

  it("throws with an OrientedBoundingBox with one zero-length axis and two parallel axes", () => {
    // Columns (10, 0, 0), (5, 0, 0) and (0, 0, 0): the box is a line
    const halfAxes = new Matrix3(10.0, 5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    const obb = new OrientedBoundingBox(Cartesian3.ZERO, halfAxes);
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(createOptions({ area: obb })),
    ).toThrowDeveloperError();
  });

  it("throws when minimumHeight is greater than maximumHeight", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({
            area: new BoundingRegion(rectangle, 100.0, 0.0),
          }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when a height is not finite", () => {
    const heights = [
      [NaN, 500.0],
      [0.0, NaN],
      [-Infinity, 500.0],
      [0.0, Infinity],
    ];
    for (const [minimumHeight, maximumHeight] of heights) {
      expect(
        () =>
          new Cesium3DTilesetRefinementConstraint(
            createOptions({
              area: new BoundingRegion(rectangle, minimumHeight, maximumHeight),
            }),
          ),
      ).toThrowDeveloperError();
    }
  });

  it("throws without measure", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ measure: undefined }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when measure is not a function", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(createOptions({ measure: 5 })),
    ).toThrowDeveloperError();
  });

  it("throws without minimumMeasure", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ minimumMeasure: undefined }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when minimumMeasure is NaN", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ minimumMeasure: NaN }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws without maximumMeasure", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ maximumMeasure: undefined }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when maximumMeasure is NaN", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ maximumMeasure: NaN }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when minimumMeasure is negative", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ minimumMeasure: -1.0 }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when minimumMeasure is infinite", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ minimumMeasure: Infinity, maximumMeasure: Infinity }),
        ),
    ).toThrowDeveloperError();
  });

  it("throws when maximumMeasure is less than minimumMeasure", () => {
    expect(
      () =>
        new Cesium3DTilesetRefinementConstraint(
          createOptions({ minimumMeasure: 16.0, maximumMeasure: 2.0 }),
        ),
    ).toThrowDeveloperError();
  });

  it("accepts an infinite maximumMeasure", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(
      createOptions({ maximumMeasure: Infinity }),
    );
    expect(constraint.maximumMeasure).toBe(Infinity);
  });

  it("accepts equal minimumMeasure and maximumMeasure", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(
      createOptions({ minimumMeasure: 8.0, maximumMeasure: 8.0 }),
    );
    expect(constraint.minimumMeasure).toBe(8.0);
    expect(constraint.maximumMeasure).toBe(8.0);
  });

  it("intersects a region with the given heights", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(
      createOptions({
        area: new BoundingRegion(rectangle, 100.0, 200.0),
      }),
    );

    const center = Rectangle.center(rectangle);
    const probeAt = (height) =>
      new BoundingSphere(
        Cartesian3.fromRadians(center.longitude, center.latitude, height),
        1.0,
      );

    expect(constraint._intersects(probeAt(150.0))).toBe(true);
    expect(constraint._intersects(probeAt(0.0))).toBe(false);
    expect(constraint._intersects(probeAt(300.0))).toBe(false);
  });

  it("uses zero heights when a BoundingRegion omits them", () => {
    const constraint = new Cesium3DTilesetRefinementConstraint(
      createOptions({
        area: new BoundingRegion(rectangle),
      }),
    );

    const center = Rectangle.center(rectangle);
    const probeAt = (height) =>
      new BoundingSphere(
        Cartesian3.fromRadians(center.longitude, center.latitude, height),
        1.0,
      );

    expect(constraint._intersects(probeAt(0.0))).toBe(true);
    expect(constraint._intersects(probeAt(100.0))).toBe(false);
  });

  describe("fromGeometricError", () => {
    it("creates a fixed level of detail", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromGeometricError(
        {
          area: region,
          geometricError: 4.0,
        },
      );
      expect(constraint.minimumMeasure).toBe(4.0);
      expect(constraint.maximumMeasure).toBe(4.0);
    });

    it("creates a range", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromGeometricError(
        {
          area: region,
          minimumGeometricError: 2.0,
          maximumGeometricError: 16.0,
        },
      );
      expect(constraint.minimumMeasure).toBe(2.0);
      expect(constraint.maximumMeasure).toBe(16.0);
    });

    it("passes the other options through", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromGeometricError(
        {
          area: new BoundingRegion(rectangle, 100.0, 200.0),
          minimumGeometricError: 2.0,
          maximumGeometricError: 16.0,
          enabled: false,
        },
      );
      expect(constraint.area.minimumHeight).toBe(100.0);
      expect(constraint.area.maximumHeight).toBe(200.0);
      expect(constraint.enabled).toBe(false);
    });

    it("uses the tile's geometric error as the measure", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromGeometricError(
        {
          area: region,
          geometricError: 4.0,
        },
      );
      const tile = { geometricError: 5.0 };
      expect(constraint.measure(tile, 0)).toBe(5.0);
    });

    it("shares the measure function between constraints", () => {
      const first = Cesium3DTilesetRefinementConstraint.fromGeometricError({
        area: region,
        geometricError: 4.0,
      });
      const second = Cesium3DTilesetRefinementConstraint.fromGeometricError({
        area: region,
        minimumGeometricError: 2.0,
        maximumGeometricError: 16.0,
      });
      expect(first.measure).toBe(second.measure);
    });

    it("throws without a geometric error", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with both a geometric error and a range", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: 4.0,
          minimumGeometricError: 2.0,
          maximumGeometricError: 16.0,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the geometric error is not a number", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: "2",
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the geometric error is negative", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: -1.0,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when an end of the range is NaN", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          minimumGeometricError: NaN,
          maximumGeometricError: 16.0,
        }),
      ).toThrowDeveloperError();
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          minimumGeometricError: 2.0,
          maximumGeometricError: NaN,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the geometric error is infinite", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: Infinity,
        }),
      ).toThrowDeveloperError("options.geometricError must be finite.");
    });

    it("throws when the minimum geometric error is infinite", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          minimumGeometricError: Infinity,
          maximumGeometricError: Infinity,
        }),
      ).toThrowDeveloperError("options.minimumGeometricError must be finite.");
    });

    it("creates a range with an infinite maximum", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromGeometricError(
        {
          area: region,
          minimumGeometricError: 2.0,
          maximumGeometricError: Infinity,
        },
      );
      expect(constraint.minimumMeasure).toBe(2.0);
      expect(constraint.maximumMeasure).toBe(Infinity);
    });

    it("throws when the minimum geometric error is greater than the maximum", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          minimumGeometricError: 16.0,
          maximumGeometricError: 2.0,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with only one end of the range", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          minimumGeometricError: 2.0,
        }),
      ).toThrowDeveloperError();
    });
  });

  describe("fromDepth", () => {
    it("creates a fixed level of detail", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromDepth({
        area: region,
        depth: 3,
      });
      expect(constraint.minimumMeasure).toBe(0.125);
      expect(constraint.maximumMeasure).toBe(0.125);
    });

    it("creates a range with the fine end from the maximum depth", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromDepth({
        area: region,
        minimumDepth: 1,
        maximumDepth: 4,
      });
      expect(constraint.minimumMeasure).toBe(0.0625);
      expect(constraint.maximumMeasure).toBe(0.5);
    });

    it("maps depth 0 to a measure of 1", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromDepth({
        area: region,
        depth: 0,
      });
      expect(constraint.minimumMeasure).toBe(1.0);
      expect(constraint.maximumMeasure).toBe(1.0);
    });

    it("passes the other options through", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromDepth({
        area: new BoundingRegion(rectangle, 100.0, 200.0),
        minimumDepth: 1,
        maximumDepth: 4,
        enabled: false,
      });
      expect(constraint.area.minimumHeight).toBe(100.0);
      expect(constraint.area.maximumHeight).toBe(200.0);
      expect(constraint.enabled).toBe(false);
    });

    it("uses 2 to the power of minus the depth as the measure", () => {
      const constraint = Cesium3DTilesetRefinementConstraint.fromDepth({
        area: region,
        depth: 3,
      });
      const tile = { geometricError: 5.0 };
      expect(constraint.measure(tile, 0)).toBe(1.0);
      expect(constraint.measure(tile, 3)).toBe(0.125);
    });

    it("shares the measure function between constraints", () => {
      const first = Cesium3DTilesetRefinementConstraint.fromDepth({
        area: region,
        depth: 3,
      });
      const second = Cesium3DTilesetRefinementConstraint.fromDepth({
        area: region,
        minimumDepth: 1,
        maximumDepth: 4,
      });
      expect(first.measure).toBe(second.measure);
    });

    it("throws without a depth", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({ area: region }),
      ).toThrowDeveloperError();
    });

    it("throws with both a depth and a range", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          depth: 3,
          minimumDepth: 1,
          maximumDepth: 4,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with only one end of the range", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          maximumDepth: 4,
        }),
      ).toThrowDeveloperError();
    });

    it("throws when the minimum depth is greater than the maximum depth", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          minimumDepth: 4,
          maximumDepth: 1,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with a depth that is not an integer", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          depth: 2.5,
        }),
      ).toThrowDeveloperError();
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          minimumDepth: 1,
          maximumDepth: 4.5,
        }),
      ).toThrowDeveloperError();
    });

    it("throws with a negative depth", () => {
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          depth: -1,
        }),
      ).toThrowDeveloperError();
      expect(() =>
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          minimumDepth: -1,
          maximumDepth: 4,
        }),
      ).toThrowDeveloperError();
    });
  });
});
