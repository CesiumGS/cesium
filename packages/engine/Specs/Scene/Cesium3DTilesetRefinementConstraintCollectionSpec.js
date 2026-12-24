import {
  BoundingRegion,
  BoundingSphere,
  Cartesian3,
  Math as CesiumMath,
  Rectangle,
} from "@cesium/core";
import {
  Cesium3DTilesetRefinementConstraint,
  Cesium3DTilesetRefinementConstraintCollection,
} from "../../index.js";

describe("Scene/Cesium3DTilesetRefinementConstraintCollection", () => {
  const region = new BoundingRegion(
    Rectangle.fromDegrees(-75.2, 39.9, -75.1, 40.0),
    -1000.0,
    10000.0,
  );

  function createConstraint() {
    return Cesium3DTilesetRefinementConstraint.fromGeometricError({
      area: region,
      geometricError: 4.0,
    });
  }

  it("constructs empty", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    expect(collection.length).toBe(0);
  });

  it("adds a constraint", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    const constraint = createConstraint();

    const added = collection.add(constraint);

    expect(added).toBe(constraint);
    expect(collection.length).toBe(1);
    expect(collection.get(0)).toBe(constraint);
    expect(collection.contains(constraint)).toBe(true);
  });

  it("sets the constraint's collection when added", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    const constraint = createConstraint();

    collection.add(constraint);

    expect(constraint._collection).toBe(collection);
  });

  it("removes a constraint", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    const first = createConstraint();
    const second = createConstraint();
    collection.add(first);
    collection.add(second);

    expect(collection.remove(first)).toBe(true);

    expect(collection.length).toBe(1);
    expect(collection.contains(first)).toBe(false);
    expect(collection.get(0)).toBe(second);
    expect(first._collection).toBeUndefined();
  });

  it("returns false when removing a constraint it does not contain", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    const constraint = createConstraint();

    expect(collection.remove(constraint)).toBe(false);
  });

  it("removes all constraints", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    const first = createConstraint();
    const second = createConstraint();
    collection.add(first);
    collection.add(second);

    collection.removeAll();

    expect(collection.length).toBe(0);
    expect(first._collection).toBeUndefined();
    expect(second._collection).toBeUndefined();
  });

  it("throws when adding without a constraint", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    expect(() => collection.add(undefined)).toThrowDeveloperError();
  });

  it("throws when adding an object that is not a constraint", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    expect(() => collection.add({ enabled: true })).toThrowDeveloperError();
    expect(collection.length).toBe(0);
  });

  it("throws when adding a constraint twice", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    const constraint = collection.add(createConstraint());

    expect(() => collection.add(constraint)).toThrowDeveloperError();
    expect(collection.length).toBe(1);
  });

  it("throws when adding a constraint from another collection", () => {
    const first = new Cesium3DTilesetRefinementConstraintCollection();
    const second = new Cesium3DTilesetRefinementConstraintCollection();
    const constraint = first.add(createConstraint());

    expect(() => second.add(constraint)).toThrowDeveloperError();
    expect(second.length).toBe(0);
    expect(constraint._collection).toBe(first);
  });

  it("adds a constraint to another collection after removal", () => {
    const first = new Cesium3DTilesetRefinementConstraintCollection();
    const second = new Cesium3DTilesetRefinementConstraintCollection();
    const constraint = first.add(createConstraint());
    first.remove(constraint);

    second.add(constraint);

    expect(second.contains(constraint)).toBe(true);
    expect(constraint._collection).toBe(second);
  });

  it("throws when adding more than 31 constraints", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    for (let i = 0; i < 31; ++i) {
      collection.add(createConstraint());
    }

    expect(() => collection.add(createConstraint())).toThrowDeveloperError();
    expect(collection.length).toBe(31);
  });

  it("starts with an empty active mask", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    expect(collection._activeMask).toBe(0);
  });

  it("sets a bit for each enabled constraint", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();

    collection.add(createConstraint());
    collection.add(createConstraint());

    expect(collection._activeMask).toBe(0b11);
  });

  it("clears the bit of a disabled constraint", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    collection.add(createConstraint());
    const second = collection.add(createConstraint());

    second.enabled = false;
    expect(collection._activeMask).toBe(0b01);

    second.enabled = true;
    expect(collection._activeMask).toBe(0b11);
  });

  it("recomputes the mask after a removal", () => {
    const collection = new Cesium3DTilesetRefinementConstraintCollection();
    const first = collection.add(createConstraint());
    collection.add(createConstraint());
    const third = collection.add(createConstraint());
    third.enabled = false;
    expect(collection._activeMask).toBe(0b011);

    collection.remove(first);

    expect(collection._activeMask).toBe(0b01);
  });

  describe("computeMask", () => {
    function createSphereConstraint(x) {
      return Cesium3DTilesetRefinementConstraint.fromGeometricError({
        area: new BoundingSphere(new Cartesian3(x, 0.0, 0.0), 10.0),
        geometricError: 4.0,
      });
    }

    function createTile(x, radius) {
      return {
        _boundingVolume: new BoundingSphere(
          new Cartesian3(x, 0.0, 0.0),
          radius,
        ),
      };
    }

    function createCollection() {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(createSphereConstraint(0.0));
      collection.add(createSphereConstraint(1000.0));
      collection.add(createSphereConstraint(2000.0));
      return collection;
    }

    it("keeps the constraints whose areas the tile intersects", () => {
      const collection = createCollection();
      const tile = createTile(0.0, 1.0);

      expect(collection.computeMask(tile, 0b111)).toBe(0b001);
    });

    it("returns 0 for a tile outside every area", () => {
      const collection = createCollection();
      const tile = createTile(5000.0, 1.0);

      expect(collection.computeMask(tile, 0b111)).toBe(0);
    });

    it("keeps both constraints when the tile intersects two disjoint areas", () => {
      const collection = createCollection();
      const tile = createTile(500.0, 600.0);

      expect(collection.computeMask(tile, 0b111)).toBe(0b011);
    });

    it("only tests constraints in the parent mask", () => {
      const collection = createCollection();
      const tile = createTile(0.0, 1.0);
      const constraint = collection.get(0);
      spyOn(constraint, "_intersects").and.callThrough();

      expect(collection.computeMask(tile, 0b110)).toBe(0);
      expect(constraint._intersects).not.toHaveBeenCalled();
    });
  });

  describe("classify", () => {
    const RefinementDecision =
      Cesium3DTilesetRefinementConstraintCollection.RefinementDecision;

    function createRangeConstraint() {
      return Cesium3DTilesetRefinementConstraint.fromGeometricError({
        area: region,
        minimumGeometricError: 2.0,
        maximumGeometricError: 16.0,
      });
    }

    function createFixedConstraint() {
      return Cesium3DTilesetRefinementConstraint.fromGeometricError({
        area: region,
        geometricError: 2.0,
      });
    }

    it("refines a tile coarser than the range", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const constraint = collection.add(createRangeConstraint());

      expect(collection.classify(constraint, 32.0)).toBe(
        RefinementDecision.REFINE,
      );
    });

    it("defers a tile inside the range", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const constraint = collection.add(createRangeConstraint());

      expect(collection.classify(constraint, 8.0)).toBe(
        RefinementDecision.DEFER,
      );
    });

    it("stops a tile at the fine bound", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const constraint = collection.add(createRangeConstraint());

      expect(collection.classify(constraint, 2.0)).toBe(
        RefinementDecision.STOP,
      );
    });

    it("stops a tile finer than the range", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const constraint = collection.add(createRangeConstraint());

      expect(collection.classify(constraint, 1.0)).toBe(
        RefinementDecision.STOP,
      );
    });

    it("refines or stops at a fixed level of detail", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const constraint = collection.add(createFixedConstraint());

      expect(collection.classify(constraint, 4.0)).toBe(
        RefinementDecision.REFINE,
      );
      expect(collection.classify(constraint, 2.0)).toBe(
        RefinementDecision.STOP,
      );
    });

    it("defers an invalid measure", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const constraint = collection.add(createRangeConstraint());

      expect(collection.classify(constraint, NaN)).toBe(
        RefinementDecision.DEFER,
      );
      expect(collection.classify(constraint, -1.0)).toBe(
        RefinementDecision.DEFER,
      );
    });
  });

  describe("combine", () => {
    const RefinementDecision =
      Cesium3DTilesetRefinementConstraintCollection.RefinementDecision;

    function createConstraint(minimumMeasure, maximumMeasure, measure) {
      return new Cesium3DTilesetRefinementConstraint({
        area: region,
        measure: measure ?? ((tile) => tile.geometricError),
        minimumMeasure: minimumMeasure,
        maximumMeasure: maximumMeasure,
      });
    }

    function createMeasureSpy() {
      return jasmine
        .createSpy("measure")
        .and.callFake((tile) => tile.geometricError);
    }

    function createTile(geometricError, depth) {
      return {
        geometricError: geometricError,
        _refinementConstraintDepth: depth ?? 0,
      };
    }

    it("defers when the mask is 0", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(createConstraint(2.0, 2.0));

      expect(collection.combine(0, createTile(2.0))).toBe(
        RefinementDecision.DEFER,
      );
    });

    it("defers when the mask holds no constraint of the collection", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(createConstraint(2.0, 2.0));
      collection.add(createConstraint(2.0, 2.0));
      collection.add(createConstraint(2.0, 2.0));

      expect(collection.combine(0b1000, createTile(2.0))).toBe(
        RefinementDecision.DEFER,
      );
    });

    it("stops when every constraint returns STOP", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(createConstraint(2.0, 2.0));
      collection.add(createConstraint(32.0, 32.0));

      expect(collection.combine(0b11, createTile(2.0))).toBe(
        RefinementDecision.STOP,
      );
    });

    it("refines when any constraint returns REFINE", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(createConstraint(2.0, 2.0));
      collection.add(createConstraint(32.0, 32.0));

      expect(collection.combine(0b11, createTile(32.0))).toBe(
        RefinementDecision.REFINE,
      );
    });

    it("stops evaluating constraints after a REFINE", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const secondMeasure = createMeasureSpy();
      collection.add(createConstraint(2.0, 2.0));
      collection.add(createConstraint(32.0, 32.0, secondMeasure));

      expect(collection.combine(0b11, createTile(32.0))).toBe(
        RefinementDecision.REFINE,
      );
      expect(secondMeasure).not.toHaveBeenCalled();
    });

    it("defers when one constraint returns DEFER and none returns REFINE", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(createConstraint(2.0, 16.0));
      collection.add(createConstraint(32.0, 32.0));

      expect(collection.combine(0b11, createTile(8.0))).toBe(
        RefinementDecision.DEFER,
      );
    });

    it("evaluates only the constraints in the mask", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const firstMeasure = createMeasureSpy();
      const secondMeasure = createMeasureSpy();
      collection.add(createConstraint(2.0, 2.0, firstMeasure));
      collection.add(createConstraint(2.0, 2.0, secondMeasure));

      collection.combine(0b10, createTile(2.0));

      expect(firstMeasure).not.toHaveBeenCalled();
      expect(secondMeasure).toHaveBeenCalled();
    });

    it("passes the measured tile and its depth to the measure", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const measure = createMeasureSpy();
      collection.add(createConstraint(2.0, 2.0, measure));
      const tile = createTile(4.0, 3);

      collection.combine(0b1, tile);

      expect(measure).toHaveBeenCalledWith(tile, 3);
    });

    it("evaluates the tile with each constraint's own measure", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      const depthMeasure = (tile, depth) => Math.pow(2.0, -depth);
      collection.add(createConstraint(2.0, 2.0));
      collection.add(createConstraint(0.25, 0.25, depthMeasure));

      // The tile's geometric error of 1 is finer than the fixed 2, so that
      // constraint stops, but at depth 1 the depth measure is 0.5, which is
      // coarser than 0.25.
      expect(collection.combine(0b11, createTile(1.0, 1))).toBe(
        RefinementDecision.REFINE,
      );
      // At depth 2 the depth measure is 0.25, so both constraints stop.
      expect(collection.combine(0b11, createTile(1.0, 2))).toBe(
        RefinementDecision.STOP,
      );
    });
  });

  describe("adjustScreenSpaceError", () => {
    const threshold = 16.0;
    const refinedError = threshold + CesiumMath.EPSILON5 * threshold;

    // The constraint returns REFINE above 16, DEFER between 2 and 16, and STOP
    // at 2 and below.
    function createCollection(measure) {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(
        new Cesium3DTilesetRefinementConstraint({
          area: region,
          measure: measure ?? ((tile) => tile.geometricError),
          minimumMeasure: 2.0,
          maximumMeasure: 16.0,
        }),
      );
      return collection;
    }

    function createTile(geometricError, parent) {
      return {
        geometricError: geometricError,
        parent: parent,
        _refinementConstraintDepth: 0,
        _refinementConstraintMask: 0b1,
      };
    }

    it("raises the error above the threshold for REFINE", () => {
      const collection = createCollection();
      const tile = createTile(32.0);

      const error = collection.adjustScreenSpaceError(
        tile,
        false,
        false,
        3.0,
        threshold,
      );

      expect(error).toBe(refinedError);
      expect(error).toBeGreaterThan(threshold);
    });

    it("keeps a larger camera error for REFINE", () => {
      const collection = createCollection();
      const tile = createTile(32.0);

      expect(
        collection.adjustScreenSpaceError(tile, false, false, 40.0, threshold),
      ).toBe(40.0);
    });

    it("caps the error at the threshold for STOP", () => {
      const collection = createCollection();
      const tile = createTile(2.0);

      expect(
        collection.adjustScreenSpaceError(tile, false, false, 40.0, threshold),
      ).toBe(threshold);
    });

    it("keeps a smaller camera error for STOP", () => {
      const collection = createCollection();
      const tile = createTile(2.0);

      expect(
        collection.adjustScreenSpaceError(tile, false, false, 3.0, threshold),
      ).toBe(3.0);
    });

    it("leaves the error unchanged for DEFER", () => {
      const collection = createCollection();
      const tile = createTile(8.0);

      expect(
        collection.adjustScreenSpaceError(tile, false, false, 3.0, threshold),
      ).toBe(3.0);
      expect(
        collection.adjustScreenSpaceError(tile, false, false, 40.0, threshold),
      ).toBe(40.0);
    });

    it("leaves the error unchanged when the mask is empty", () => {
      const measure = jasmine.createSpy("measure");
      const collection = createCollection(measure);
      const tile = createTile(2.0);
      tile._refinementConstraintMask = 0;

      expect(
        collection.adjustScreenSpaceError(tile, false, false, 40.0, threshold),
      ).toBe(40.0);
      expect(measure).not.toHaveBeenCalled();
    });

    it("leaves the error unchanged in the progressive resolution call for REFINE", () => {
      const collection = createCollection();
      const tile = createTile(32.0);

      expect(
        collection.adjustScreenSpaceError(tile, false, true, 3.0, threshold),
      ).toBe(3.0);
    });

    it("caps the error in the progressive resolution call for STOP", () => {
      const collection = createCollection();
      const tile = createTile(2.0);

      expect(
        collection.adjustScreenSpaceError(tile, false, true, 40.0, threshold),
      ).toBe(threshold);
    });

    it("measures the parent when using the parent's geometric error", () => {
      const measure = jasmine
        .createSpy("measure")
        .and.callFake((tile) => tile.geometricError);
      const collection = createCollection(measure);
      const parent = createTile(32.0);
      parent._refinementConstraintDepth = 2;
      const tile = createTile(2.0, parent);
      tile._refinementConstraintDepth = 3;

      // The tile alone would stop, but its parent refines.
      expect(
        collection.adjustScreenSpaceError(tile, true, false, 3.0, threshold),
      ).toBe(refinedError);
      expect(measure).toHaveBeenCalledWith(parent, 2);
      expect(measure).not.toHaveBeenCalledWith(tile, 3);
    });

    it("raises the root's error when it is tested with the tileset's geometric error", () => {
      const collection = createCollection();
      const tile = createTile(2.0);

      expect(
        collection.adjustScreenSpaceError(tile, true, false, 3.0, threshold),
      ).toBe(refinedError);
    });

    it("uses an absolute epsilon for a small threshold", () => {
      const collection = createCollection();
      const tile = createTile(32.0);

      expect(
        collection.adjustScreenSpaceError(tile, false, false, 0.1, 0.5),
      ).toBe(0.5 + CesiumMath.EPSILON5);
    });
  });

  describe("constraints from the factories", () => {
    const RefinementDecision =
      Cesium3DTilesetRefinementConstraintCollection.RefinementDecision;
    const threshold = 16.0;
    const refinedError = threshold + CesiumMath.EPSILON5 * threshold;

    function createTile(geometricError, depth, mask) {
      return {
        geometricError: geometricError,
        parent: undefined,
        _refinementConstraintDepth: depth,
        _refinementConstraintMask: mask,
      };
    }

    // Bounds the camera error the way Cesium3DTile.getScreenSpaceError does
    function bound(collection, tile, cameraError) {
      return collection.adjustScreenSpaceError(
        tile,
        false,
        false,
        cameraError,
        threshold,
      );
    }

    it("stops at depth n with a fixed depth of n", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          depth: 3,
        }),
      );
      const above = createTile(1.0, 2, 0b1);
      const at = createTile(1.0, 3, 0b1);

      expect(collection.combine(0b1, above)).toBe(RefinementDecision.REFINE);
      expect(bound(collection, above, 3.0)).toBe(refinedError);

      expect(collection.combine(0b1, at)).toBe(RefinementDecision.STOP);
      expect(bound(collection, at, 40.0)).toBe(threshold);
    });

    it("leaves the depths inside a depth range to the camera", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          minimumDepth: 1,
          maximumDepth: 4,
        }),
      );

      expect(collection.combine(0b1, createTile(1.0, 0, 0b1))).toBe(
        RefinementDecision.REFINE,
      );
      expect(collection.combine(0b1, createTile(1.0, 1, 0b1))).toBe(
        RefinementDecision.DEFER,
      );
      expect(collection.combine(0b1, createTile(1.0, 3, 0b1))).toBe(
        RefinementDecision.DEFER,
      );
      expect(collection.combine(0b1, createTile(1.0, 4, 0b1))).toBe(
        RefinementDecision.STOP,
      );

      const inside = createTile(1.0, 2, 0b1);
      expect(bound(collection, inside, 3.0)).toBe(3.0);
      expect(bound(collection, inside, 40.0)).toBe(40.0);
    });

    it("combines a fixed constraint and a range constraint in the same area", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: 4.0,
        }),
      );
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          minimumGeometricError: 2.0,
          maximumGeometricError: 16.0,
        }),
      );

      // Coarser than the fixed level: the fixed constraint refines
      const coarse = createTile(8.0, 0, 0b11);
      expect(collection.combine(0b11, coarse)).toBe(RefinementDecision.REFINE);
      expect(bound(collection, coarse, 3.0)).toBe(refinedError);

      // At the fixed level: the fixed constraint stops, but the range allows
      // finer tiles, so the camera decides
      const fixed = createTile(4.0, 0, 0b11);
      expect(collection.combine(0b11, fixed)).toBe(RefinementDecision.DEFER);
      expect(bound(collection, fixed, 40.0)).toBe(40.0);

      // At the fine end of the range: both stop
      const fine = createTile(2.0, 0, 0b11);
      expect(collection.combine(0b11, fine)).toBe(RefinementDecision.STOP);
      expect(bound(collection, fine, 40.0)).toBe(threshold);
    });

    it("applies the finer fixed level when both constraints apply", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: 8.0,
        }),
      );
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: 2.0,
        }),
      );

      // Only the coarser constraint applies: stops at its level
      const coarseOnly = createTile(8.0, 0, 0b01);
      expect(collection.combine(0b01, coarseOnly)).toBe(
        RefinementDecision.STOP,
      );
      expect(bound(collection, coarseOnly, 40.0)).toBe(threshold);

      // Both apply: the finer constraint refines past the coarser level
      const between = createTile(4.0, 0, 0b11);
      expect(collection.combine(0b11, between)).toBe(RefinementDecision.REFINE);
      expect(bound(collection, between, 3.0)).toBe(refinedError);

      // Both apply, at the finer level: both stop
      const fine = createTile(2.0, 0, 0b11);
      expect(collection.combine(0b11, fine)).toBe(RefinementDecision.STOP);
      expect(bound(collection, fine, 40.0)).toBe(threshold);
    });

    it("combines a depth constraint and a geometric error constraint on the same tile", () => {
      const collection = new Cesium3DTilesetRefinementConstraintCollection();
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromGeometricError({
          area: region,
          geometricError: 2.0,
        }),
      );
      collection.add(
        Cesium3DTilesetRefinementConstraint.fromDepth({
          area: region,
          depth: 2,
        }),
      );

      // Fine enough by geometric error, too shallow by depth
      const shallow = createTile(1.0, 1, 0b11);
      expect(collection.combine(0b11, shallow)).toBe(RefinementDecision.REFINE);
      expect(bound(collection, shallow, 3.0)).toBe(refinedError);

      // Deep enough by depth, too coarse by geometric error
      const coarse = createTile(4.0, 2, 0b11);
      expect(collection.combine(0b11, coarse)).toBe(RefinementDecision.REFINE);
      expect(bound(collection, coarse, 3.0)).toBe(refinedError);

      // Fine enough by both
      const both = createTile(2.0, 2, 0b11);
      expect(collection.combine(0b11, both)).toBe(RefinementDecision.STOP);
      expect(bound(collection, both, 40.0)).toBe(threshold);
    });
  });
});
