// @ts-check

import {
  BoundingRegion,
  BoundingSphere,
  Cartesian3,
  DeveloperError,
  Ellipsoid,
  Frozen,
  Math as CesiumMath,
  Matrix3,
  OrientedBoundingBox,
  defined,
} from "@cesium/core";
/** @import Cesium3DTile from "./Cesium3DTile.js"; */

const scratchColumns = [new Cartesian3(), new Cartesian3(), new Cartesian3()];
const scratchNormal = new Cartesian3();

/**
 * Checks that a box area is flat in at most one direction. A box with more
 * than one zero-length axis, or with one zero-length axis and the other two
 * parallel, is a line or a point.
 *
 * @param {OrientedBoundingBox} box The box.
 * @exception {DeveloperError} options.area must not be flat in more than one direction.
 * @private
 */
function checkBoxArea(box) {
  let flatIndex = -1;
  let flatCount = 0;
  for (let i = 0; i < 3; ++i) {
    const column = Matrix3.getColumn(box.halfAxes, i, scratchColumns[i]);
    if (Cartesian3.magnitude(column) < CesiumMath.EPSILON10) {
      flatIndex = i;
      ++flatCount;
    }
  }

  if (flatCount === 1) {
    const first = scratchColumns[(flatIndex + 1) % 3];
    const second = scratchColumns[(flatIndex + 2) % 3];
    const normal = Cartesian3.cross(first, second, scratchNormal);
    const lengths = Cartesian3.magnitude(first) * Cartesian3.magnitude(second);
    if (Cartesian3.magnitude(normal) < CesiumMath.EPSILON10 * lengths) {
      // The other two axes are parallel, so the box is a line
      flatCount = 2;
    }
  }

  if (flatCount > 1) {
    throw new DeveloperError(
      "options.area must not be flat in more than one direction.",
    );
  }
}

/**
 * Gets the volume to test from a tile's bounding volume: an oriented box or a
 * sphere. Other tile volumes, like S2 cells, are tested by their bounding
 * sphere.
 *
 * @param {*} volume A tile bounding volume, an OrientedBoundingBox, or a BoundingSphere.
 * @returns {OrientedBoundingBox|BoundingSphere} The volume to test.
 * @private
 */
function getTestVolume(volume) {
  if (
    volume instanceof OrientedBoundingBox ||
    volume instanceof BoundingSphere
  ) {
    return volume;
  }
  const inner = volume.boundingVolume;
  if (inner instanceof OrientedBoundingBox || inner instanceof BoundingSphere) {
    return inner;
  }
  return volume.boundingSphere;
}

/**
 * Returns the geometric error of a tile.
 *
 * @param {Cesium3DTile} tile The tile.
 * @returns {number} The tile's geometric error.
 * @private
 */
function geometricErrorMeasure(tile) {
  return tile.geometricError;
}

/**
 * Returns 2<sup>-depth</sup>, so deeper tiles have a smaller measure.
 *
 * @param {Cesium3DTile} tile The tile.
 * @param {number} depth The tile's depth in the tree, with the root at 0.
 * @returns {number} The tile's measure.
 * @private
 */
function depthMeasure(tile, depth) {
  return Math.pow(2.0, -depth);
}

/**
 * Throws unless a geometric error is a number greater than or equal to 0.
 *
 * @param {*} geometricError The geometric error.
 * @param {string} name The option name, for the error message.
 * @param {boolean} allowInfinity Whether the geometric error may be infinite.
 * @private
 */
function checkGeometricError(geometricError, name, allowInfinity) {
  if (
    typeof geometricError !== "number" ||
    Number.isNaN(geometricError) ||
    geometricError < 0.0
  ) {
    throw new DeveloperError(
      `options.${name} must be a number greater than or equal to 0.`,
    );
  }
  if (!allowInfinity && !Number.isFinite(geometricError)) {
    throw new DeveloperError(`options.${name} must be finite.`);
  }
}

/**
 * Throws unless a depth is an integer greater than or equal to 0.
 *
 * @param {number} depth The depth.
 * @param {string} name The option name, for the error message.
 * @private
 */
function checkDepth(depth, name) {
  if (!Number.isInteger(depth) || depth < 0) {
    throw new DeveloperError(
      `options.${name} must be an integer greater than or equal to 0.`,
    );
  }
}

/**
 * A function that measures how coarse a tile is. Larger values mean coarser,
 * so the measure should decrease as the tileset refines. NaN and negative
 * values leave the refinement decision to the screen space error.
 *
 * @callback Cesium3DTilesetRefinementConstraintMeasureCallback
 * @param {Cesium3DTile} tile The tile.
 * @param {number} depth The tile's depth in the tree, with the root at 0.
 * @returns {number} The tile's measure.
 */

/**
 * @typedef {object} Cesium3DTilesetRefinementConstraintOptions
 * @property {BoundingRegion|OrientedBoundingBox|BoundingSphere} area The bounding volume of the area in which the constraint applies.
 * @property {Cesium3DTilesetRefinementConstraintMeasureCallback} measure The function that returns how coarse a tile is.
 * @property {number} minimumMeasure The fine bound. The constraint stops refinement at or below this measure.
 * @property {number} maximumMeasure The coarse bound. The constraint requires refinement above this measure.
 * @property {boolean} [enabled=true] Whether the constraint is enabled.
 */

/**
 * @typedef {object} Cesium3DTilesetRefinementConstraintGeometricErrorOptions
 * @property {BoundingRegion|OrientedBoundingBox|BoundingSphere} area The bounding volume of the area in which the constraint applies.
 * @property {number} [geometricError] The geometric error threshold, in meters, for a fixed level of detail. Use instead of a range.
 * @property {number} [minimumGeometricError] The fine bound, in meters. The constraint stops refinement at or below this geometric error.
 * @property {number} [maximumGeometricError] The coarse bound, in meters. The constraint requires refinement above this geometric error.
 * @property {boolean} [enabled=true] Whether the constraint is enabled.
 */

/**
 * @typedef {object} Cesium3DTilesetRefinementConstraintDepthOptions
 * @property {BoundingRegion|OrientedBoundingBox|BoundingSphere} area The bounding volume of the area in which the constraint applies.
 * @property {number} [depth] The depth to select in the area, with the tileset root at 0. Use instead of a range.
 * @property {number} [minimumDepth] The coarse bound. The constraint requires refinement of tiles shallower than this depth.
 * @property {number} [maximumDepth] The fine bound. The constraint stops refinement at this depth and deeper.
 * @property {boolean} [enabled=true] Whether the constraint is enabled.
 */

/**
 * Constrains the level of detail of a {@link Cesium3DTileset} within an area
 * to a fixed level or a range. Within the range, the camera's screen space
 * error decides as usual. Constraints act through the screen space error that
 * decides whether a tile refines. They do not change the tileset's structure
 * or the levels of detail it has.
 * <p>
 * The area is a volume: a {@link BoundingRegion}, an
 * {@link OrientedBoundingBox}, or a {@link BoundingSphere}. A tile is in the
 * area when its bounding volume intersects it. A region is tested as the
 * oriented box around it, on {@link Ellipsoid.default}. A box with one
 * zero-length axis is a flat sheet through its center. Tiles with a box or a
 * sphere are tested by that volume. Other tile volumes, such as S2 cells, are
 * tested by their bounding sphere.
 * </p>
 * <p>
 * When several constraints apply to a tile, the finer level of detail wins:
 * the tile refines if any constraint requires refinement, and stops only if
 * every constraint that applies to it stops. Otherwise, the camera decides.
 * </p>
 * <p>
 * Constraints apply in every scene mode. They act on the tiles the camera's
 * traversal visits, and do not load tiles outside the camera's view on their
 * own.
 * </p>
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */
class Cesium3DTilesetRefinementConstraint {
  /**
   * @param {Cesium3DTilesetRefinementConstraintOptions} options
   * @exception {DeveloperError} options.area is required.
   * @exception {DeveloperError} options.area must be a BoundingRegion, an OrientedBoundingBox, or a BoundingSphere.
   * @exception {DeveloperError} options.area.minimumHeight and options.area.maximumHeight must be finite numbers.
   * @exception {DeveloperError} options.area.minimumHeight must be less than or equal to options.area.maximumHeight.
   * @exception {DeveloperError} options.area must not be flat in more than one direction.
   * @exception {DeveloperError} options.measure must be a function.
   * @exception {DeveloperError} options.minimumMeasure must be a number.
   * @exception {DeveloperError} options.maximumMeasure must be a number.
   * @exception {DeveloperError} options.minimumMeasure must be finite and greater than or equal to 0.0.
   * @exception {DeveloperError} options.maximumMeasure must be greater than or equal to options.minimumMeasure.
   */
  constructor(options = Frozen.EMPTY_OBJECT) {
    const area = options.area;
    const measure = options.measure;
    const minimumMeasure = options.minimumMeasure;
    const maximumMeasure = options.maximumMeasure;

    if (!defined(area)) {
      throw new DeveloperError("options.area is required.");
    }

    let storedArea;
    if (area instanceof BoundingRegion) {
      if (
        !Number.isFinite(area.minimumHeight) ||
        !Number.isFinite(area.maximumHeight)
      ) {
        throw new DeveloperError(
          "options.area.minimumHeight and options.area.maximumHeight must be finite numbers.",
        );
      }
      if (area.minimumHeight > area.maximumHeight) {
        throw new DeveloperError(
          "options.area.minimumHeight must be less than or equal to options.area.maximumHeight.",
        );
      }
      storedArea = area.clone();
    } else if (
      area instanceof OrientedBoundingBox ||
      area instanceof BoundingSphere
    ) {
      storedArea = area.clone();
    } else {
      throw new DeveloperError(
        "options.area must be a BoundingRegion, an OrientedBoundingBox, or a BoundingSphere.",
      );
    }

    if (typeof measure !== "function") {
      throw new DeveloperError("options.measure must be a function.");
    }
    if (typeof minimumMeasure !== "number" || Number.isNaN(minimumMeasure)) {
      throw new DeveloperError("options.minimumMeasure must be a number.");
    }
    if (typeof maximumMeasure !== "number" || Number.isNaN(maximumMeasure)) {
      throw new DeveloperError("options.maximumMeasure must be a number.");
    }
    if (!Number.isFinite(minimumMeasure) || minimumMeasure < 0.0) {
      throw new DeveloperError(
        "options.minimumMeasure must be finite and greater than or equal to 0.0.",
      );
    }
    if (maximumMeasure < minimumMeasure) {
      throw new DeveloperError(
        "options.maximumMeasure must be greater than or equal to options.minimumMeasure.",
      );
    }

    this._area = storedArea;
    this._measure = measure;
    this._minimumMeasure = minimumMeasure;
    this._maximumMeasure = maximumMeasure;
    this._enabled = options.enabled ?? true;
    this._collection = undefined;

    // The area as a sphere or a box, for the intersection test
    /**
     * @type {BoundingSphere|undefined}
     * @private
     */
    this._sphere = undefined;
    /**
     * @type {OrientedBoundingBox|undefined}
     * @private
     */
    this._box = undefined;
    if (storedArea instanceof BoundingSphere) {
      this._sphere = storedArea;
    } else if (storedArea instanceof OrientedBoundingBox) {
      checkBoxArea(storedArea);
      this._box = storedArea;
    } else {
      this._box = OrientedBoundingBox.fromRectangle(
        storedArea.rectangle,
        storedArea.minimumHeight,
        storedArea.maximumHeight,
        Ellipsoid.default,
      );
    }
  }

  /**
   * Creates a refinement constraint based on geometric error. Pass either
   * <code>geometricError</code> for a fixed level of detail, or both
   * <code>minimumGeometricError</code> and <code>maximumGeometricError</code>
   * for a range.
   * <p>
   * The bounds are compared with the tile's geometric error after it is scaled
   * by the tile's transform and the tileset's model matrix. With a fixed
   * geometric error, refinement stops at the first tile whose geometric error
   * is less than or equal to it.
   * </p>
   *
   * @param {Cesium3DTilesetRefinementConstraintGeometricErrorOptions} options
   * @returns {Cesium3DTilesetRefinementConstraint} The new constraint.
   * @exception {DeveloperError} Either options.geometricError or both options.minimumGeometricError and options.maximumGeometricError are required.
   * @exception {DeveloperError} Each geometric error must be a number greater than or equal to 0.
   * @exception {DeveloperError} options.geometricError and options.minimumGeometricError must be finite.
   * @exception {DeveloperError} options.minimumGeometricError must be less than or equal to options.maximumGeometricError.
   *
   * @example
   * const constraint = Cesium.Cesium3DTilesetRefinementConstraint.fromGeometricError({
   *   area: new Cesium.BoundingRegion(
   *     Cesium.Rectangle.fromDegrees(-75.2, 39.9, -75.1, 40.0),
   *     0.0,
   *     500.0,
   *   ),
   *   minimumGeometricError: 2.0,
   *   maximumGeometricError: 16.0,
   * });
   */
  static fromGeometricError(options = Frozen.EMPTY_OBJECT) {
    const hasFixed = defined(options.geometricError);
    const hasMinimum = defined(options.minimumGeometricError);
    const hasMaximum = defined(options.maximumGeometricError);

    const isFixed = hasFixed && !hasMinimum && !hasMaximum;
    const isRange = !hasFixed && hasMinimum && hasMaximum;
    if (!isFixed && !isRange) {
      throw new DeveloperError(
        "Either options.geometricError or both options.minimumGeometricError and options.maximumGeometricError are required.",
      );
    }
    if (isFixed) {
      checkGeometricError(options.geometricError, "geometricError", false);
    } else {
      checkGeometricError(
        options.minimumGeometricError,
        "minimumGeometricError",
        false,
      );
      checkGeometricError(
        options.maximumGeometricError,
        "maximumGeometricError",
        true,
      );
      if (options.minimumGeometricError > options.maximumGeometricError) {
        throw new DeveloperError(
          "options.minimumGeometricError must be less than or equal to options.maximumGeometricError.",
        );
      }
    }

    return new Cesium3DTilesetRefinementConstraint({
      area: options.area,
      enabled: options.enabled,
      measure: geometricErrorMeasure,
      minimumMeasure: isFixed
        ? options.geometricError
        : options.minimumGeometricError,
      maximumMeasure: isFixed
        ? options.geometricError
        : options.maximumGeometricError,
    });
  }

  /**
   * Creates a refinement constraint based on tile depth. Pass either
   * <code>depth</code> for a fixed level of detail, or both
   * <code>minimumDepth</code> and <code>maximumDepth</code> for a range.
   * <p>
   * The tileset root is at depth 0, and each level of children adds 1. Depth
   * does not restart inside an external tileset. If the root has no content,
   * as in many tilesets, stopping refinement at depth 0 displays nothing. Note
   * that <code>minimumDepth</code> is the coarse end of the range and
   * <code>maximumDepth</code> the fine end, the reverse of
   * {@link Cesium3DTilesetRefinementConstraint.fromGeometricError}.
   * </p>
   *
   * @param {Cesium3DTilesetRefinementConstraintDepthOptions} options
   * @returns {Cesium3DTilesetRefinementConstraint} The new constraint.
   * @exception {DeveloperError} Either options.depth or both options.minimumDepth and options.maximumDepth are required.
   * @exception {DeveloperError} Each depth must be an integer greater than or equal to 0.
   * @exception {DeveloperError} options.minimumDepth must be less than or equal to options.maximumDepth.
   *
   * @example
   * const constraint = Cesium.Cesium3DTilesetRefinementConstraint.fromDepth({
   *   area: new Cesium.BoundingRegion(
   *     Cesium.Rectangle.fromDegrees(-75.2, 39.9, -75.1, 40.0),
   *     0.0,
   *     500.0,
   *   ),
   *   minimumDepth: 2,
   *   maximumDepth: 5,
   * });
   */
  static fromDepth(options = Frozen.EMPTY_OBJECT) {
    const hasFixed = defined(options.depth);
    const hasMinimum = defined(options.minimumDepth);
    const hasMaximum = defined(options.maximumDepth);

    const isFixed = hasFixed && !hasMinimum && !hasMaximum;
    const isRange = !hasFixed && hasMinimum && hasMaximum;
    if (!isFixed && !isRange) {
      throw new DeveloperError(
        "Either options.depth or both options.minimumDepth and options.maximumDepth are required.",
      );
    }

    let minimumDepth;
    let maximumDepth;
    if (isFixed) {
      checkDepth(options.depth, "depth");
      minimumDepth = options.depth;
      maximumDepth = options.depth;
    } else {
      checkDepth(options.minimumDepth, "minimumDepth");
      checkDepth(options.maximumDepth, "maximumDepth");
      minimumDepth = options.minimumDepth;
      maximumDepth = options.maximumDepth;
      if (minimumDepth > maximumDepth) {
        throw new DeveloperError(
          "options.minimumDepth must be less than or equal to options.maximumDepth.",
        );
      }
    }

    // The deepest tiles have the smallest measure, so the ends swap
    return new Cesium3DTilesetRefinementConstraint({
      area: options.area,
      enabled: options.enabled,
      measure: depthMeasure,
      minimumMeasure: Math.pow(2.0, -maximumDepth),
      maximumMeasure: Math.pow(2.0, -minimumDepth),
    });
  }

  /**
   * Whether a tile's bounding volume intersects the area. The tests match
   * cesium-native: a sphere intersects a volume when the distance from its
   * center to the volume is less than its radius, and two boxes intersect
   * unless an axis separates them.
   *
   * @param {*} volume A tile bounding volume, an OrientedBoundingBox, or a BoundingSphere.
   * @returns {boolean} Whether the volume intersects the area.
   * @ignore
   */
  _intersects(volume) {
    const testVolume = getTestVolume(volume);

    const sphere = this._sphere;
    if (defined(sphere)) {
      const distanceSquared = testVolume.distanceSquaredTo(sphere.center);
      return distanceSquared < sphere.radius * sphere.radius;
    }

    const box = this._box;
    if (testVolume instanceof BoundingSphere) {
      const radius = testVolume.radius;
      return box.distanceSquaredTo(testVolume.center) < radius * radius;
    }
    return box.intersectOrientedBoundingBox(testVolume);
  }

  /**
   * The bounding volume of the area in which the constraint applies, a copy of
   * the one it was created with.
   * <p>
   * Do not modify the returned value: the volume used for the intersection
   * test is built once, when the constraint is created. To change the area,
   * remove the constraint from the collection and add a new one.
   * </p>
   *
   * @type {BoundingRegion|OrientedBoundingBox|BoundingSphere}
   * @readonly
   */
  get area() {
    return this._area;
  }

  /**
   * The function that measures how coarse a tile is. Larger values mean
   * coarser.
   *
   * @type {Cesium3DTilesetRefinementConstraintMeasureCallback}
   * @readonly
   */
  get measure() {
    return this._measure;
  }

  /**
   * The fine bound of the level-of-detail range. The constraint stops
   * refinement at or below this measure.
   *
   * @type {number}
   * @readonly
   */
  get minimumMeasure() {
    return this._minimumMeasure;
  }

  /**
   * The coarse bound of the level-of-detail range. The constraint requires
   * refinement above this measure.
   *
   * @type {number}
   * @readonly
   */
  get maximumMeasure() {
    return this._maximumMeasure;
  }

  /**
   * Whether the constraint is enabled. A disabled constraint stays in its
   * collection but does not affect refinement.
   *
   * @type {boolean}
   * @default true
   */
  get enabled() {
    return this._enabled;
  }

  set enabled(value) {
    this._enabled = value;
    this._collection?._markDirty();
  }
}

export default Cesium3DTilesetRefinementConstraint;
