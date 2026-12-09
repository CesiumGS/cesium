// @ts-check

import {
  BoundingSphere,
  Cartesian3,
  DeveloperError,
  Ellipsoid,
  Frozen,
  Math as CesiumMath,
  Matrix3,
  OrientedBoundingBox,
  Rectangle,
  defined,
} from "@cesium/core";
/** @import Cesium3DTile from "./Cesium3DTile.js"; */

/**
 * Creates an empty box for {@link computeBox}.
 *
 * @returns {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} The box.
 * @private
 */
function createBox() {
  return {
    center: new Cartesian3(),
    axes: [new Cartesian3(), new Cartesian3(), new Cartesian3()],
    halfLengths: [0.0, 0.0, 0.0],
  };
}

/**
 * Splits an oriented bounding box into its center, three unit axes, and the
 * half length along each axis. A box with one zero-length axis is flat: that
 * axis becomes the normal of the other two, with a half length of 0. A box
 * that is flat in more than one direction is a line or a point. An area
 * throws for it. A tile keeps zero axes, which the tests never separate on,
 * so the test stays conservative.
 *
 * @param {OrientedBoundingBox} obb The box.
 * @param {boolean} isArea Whether the box is an area. An area throws when it is flat in more than one direction.
 * @param {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} result The box to store the result in.
 * @returns {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} The box.
 * @exception {DeveloperError} options.area must not be flat in more than one direction.
 * @private
 */
function computeBox(obb, isArea, result) {
  Cartesian3.clone(obb.center, result.center);

  let flatIndex = -1;
  let flatCount = 0;
  for (let i = 0; i < 3; ++i) {
    const axis = Matrix3.getColumn(obb.halfAxes, i, result.axes[i]);
    const length = Cartesian3.magnitude(axis);
    if (length < CesiumMath.EPSILON10) {
      Cartesian3.clone(Cartesian3.ZERO, axis);
      result.halfLengths[i] = 0.0;
      flatIndex = i;
      ++flatCount;
    } else {
      Cartesian3.divideByScalar(axis, length, axis);
      result.halfLengths[i] = length;
    }
  }

  if (flatCount === 1) {
    // A flat box: the flat axis is perpendicular to the other two
    const normal = Cartesian3.cross(
      result.axes[(flatIndex + 1) % 3],
      result.axes[(flatIndex + 2) % 3],
      result.axes[flatIndex],
    );
    const length = Cartesian3.magnitude(normal);
    if (length < CesiumMath.EPSILON10) {
      // The other two axes are parallel, so the box is a line
      Cartesian3.clone(Cartesian3.ZERO, normal);
      flatCount = 2;
    } else {
      Cartesian3.divideByScalar(normal, length, normal);
    }
  }

  if (isArea && flatCount > 1) {
    throw new DeveloperError(
      "options.area must not be flat in more than one direction.",
    );
  }
  return result;
}

const scratchOffset = new Cartesian3();
const scratchAxis = new Cartesian3();
const scratchTileBox = createBox();

/**
 * Computes the squared distance from a point to a box. It is 0 when the point
 * is inside.
 *
 * @param {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} box The box.
 * @param {Cartesian3} point The point.
 * @returns {number} The squared distance.
 * @private
 */
function boxDistanceSquaredTo(box, point) {
  const offset = Cartesian3.subtract(point, box.center, scratchOffset);
  let distanceSquared = 0.0;
  for (let i = 0; i < 3; ++i) {
    const excess =
      Math.abs(Cartesian3.dot(offset, box.axes[i])) - box.halfLengths[i];
    if (excess > 0.0) {
      distanceSquared += excess * excess;
    }
  }
  return distanceSquared;
}

/**
 * Whether an axis separates two boxes: their projections onto it do not
 * overlap. The axis does not need to be a unit vector. An axis of about zero
 * length, from parallel edges or a zero axis, never separates.
 *
 * @param {Cartesian3} axis The axis.
 * @param {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} a The first box.
 * @param {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} b The second box.
 * @param {Cartesian3} offset The center of b minus the center of a.
 * @returns {boolean} Whether the axis separates the boxes.
 * @private
 */
function separates(axis, a, b, offset) {
  if (Cartesian3.magnitudeSquared(axis) < CesiumMath.EPSILON12) {
    return false;
  }
  let radius = 0.0;
  for (let i = 0; i < 3; ++i) {
    radius += a.halfLengths[i] * Math.abs(Cartesian3.dot(a.axes[i], axis));
    radius += b.halfLengths[i] * Math.abs(Cartesian3.dot(b.axes[i], axis));
  }
  return Math.abs(Cartesian3.dot(offset, axis)) > radius;
}

/**
 * Whether two boxes intersect, by the separating axis test: the boxes are
 * apart exactly when one of the 3 face normals of either box, or one of the 9
 * cross products of an axis of each, separates them.
 *
 * @param {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} a The first box.
 * @param {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}} b The second box.
 * @returns {boolean} Whether the boxes intersect.
 * @private
 */
function boxesIntersect(a, b) {
  const offset = Cartesian3.subtract(b.center, a.center, scratchOffset);
  for (let i = 0; i < 3; ++i) {
    if (
      separates(a.axes[i], a, b, offset) ||
      separates(b.axes[i], a, b, offset)
    ) {
      return false;
    }
  }
  for (let i = 0; i < 3; ++i) {
    for (let j = 0; j < 3; ++j) {
      const axis = Cartesian3.cross(a.axes[i], b.axes[j], scratchAxis);
      if (separates(axis, a, b, offset)) {
        return false;
      }
    }
  }
  return true;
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
 * @private
 */
function checkGeometricError(geometricError, name) {
  if (
    typeof geometricError !== "number" ||
    Number.isNaN(geometricError) ||
    geometricError < 0.0
  ) {
    throw new DeveloperError(
      `options.${name} must be a number greater than or equal to 0.`,
    );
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
 * A function that returns how coarse a tile is. Larger values mean coarser.
 *
 * @callback Cesium3DTilesetAreaSelectionMeasureCallback
 * @param {Cesium3DTile} tile The tile.
 * @param {number} depth The tile's depth in the tree, with the root at 0.
 * @returns {number} The tile's measure.
 */

/**
 * A region: a rectangle on the ellipsoid, between a minimum and a maximum
 * height. The default heights cover most content on Earth.
 *
 * @typedef {object} Cesium3DTilesetAreaSelectionRegion
 * @property {Rectangle} rectangle The rectangle, in radians.
 * @property {number} [minimumHeight=-1000.0] The minimum height, in meters, above the ellipsoid.
 * @property {number} [maximumHeight=10000.0] The maximum height, in meters, above the ellipsoid.
 */

/**
 * @typedef {object} Cesium3DTilesetAreaSelectionOptions
 * @property {Cesium3DTilesetAreaSelectionRegion|OrientedBoundingBox|BoundingSphere} area The volume the area covers.
 * @property {Cesium3DTilesetAreaSelectionMeasureCallback} measure The function that returns how coarse a tile is.
 * @property {number} minimumMeasure The fine bound. Tiles at or below this measure are not refined.
 * @property {number} maximumMeasure The coarse bound. Tiles above this measure are always refined.
 * @property {boolean} [show=true] Whether the area is active.
 */

/**
 * @typedef {object} Cesium3DTilesetAreaSelectionGeometricErrorOptions
 * @property {Cesium3DTilesetAreaSelectionRegion|OrientedBoundingBox|BoundingSphere} area The volume the area covers.
 * @property {number} [geometricError] The geometric error, in meters, to select in the area. Use instead of a range.
 * @property {number} [minimumGeometricError] The fine bound, in meters. Tiles at or below this geometric error are not refined.
 * @property {number} [maximumGeometricError] The coarse bound, in meters. Tiles above this geometric error are always refined.
 * @property {boolean} [show=true] Whether the area is active.
 */

/**
 * @typedef {object} Cesium3DTilesetAreaSelectionDepthOptions
 * @property {Cesium3DTilesetAreaSelectionRegion|OrientedBoundingBox|BoundingSphere} area The volume the area covers.
 * @property {number} [depth] The depth to select in the area, with the tileset root at 0. Use instead of a range.
 * @property {number} [minimumDepth] The coarse bound. Tiles above this depth are always refined.
 * @property {number} [maximumDepth] The fine bound. Tiles at or below this depth are not refined.
 * @property {boolean} [show=true] Whether the area is active.
 */

/**
 * An area of a {@link Cesium3DTileset} in which the level of detail is kept
 * within a range, wherever the camera is.
 * <p>
 * The area is a volume: a region (a {@link Rectangle} between a minimum and a
 * maximum height, like a 3D Tiles bounding region), an
 * {@link OrientedBoundingBox}, or a {@link BoundingSphere}. A tile is in the
 * area when its bounding volume intersects it. A region is tested as the
 * oriented box around it, on the WGS84 ellipsoid. A box with one zero-length
 * axis is a flat sheet through its center. Tiles with a box or a sphere are
 * tested by that volume. Other tile volumes, such as S2 cells, are tested by
 * their bounding sphere.
 * </p>
 * <p>
 * Areas apply only in 3D, and only to the tiles the camera's traversal visits.
 * Tiles in an area that the camera does not see are not loaded. In 2D and
 * Columbus view, the camera decides as usual.
 * </p>
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */
class Cesium3DTilesetAreaSelection {
  /**
   * @param {Cesium3DTilesetAreaSelectionOptions} options
   * @exception {DeveloperError} options.area is required.
   * @exception {DeveloperError} options.area must be a region, an OrientedBoundingBox, or a BoundingSphere.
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
    if (area instanceof OrientedBoundingBox || area instanceof BoundingSphere) {
      storedArea = area.clone();
    } else if (area.rectangle instanceof Rectangle) {
      // Store a copy of the region with both heights set
      const minimumHeight = area.minimumHeight ?? -1000.0;
      const maximumHeight = area.maximumHeight ?? 10000.0;
      if (minimumHeight > maximumHeight) {
        throw new DeveloperError(
          "options.area.minimumHeight must be less than or equal to options.area.maximumHeight.",
        );
      }
      storedArea = {
        rectangle: area.rectangle.clone(),
        minimumHeight: minimumHeight,
        maximumHeight: maximumHeight,
      };
    } else {
      throw new DeveloperError(
        "options.area must be a region, an OrientedBoundingBox, or a BoundingSphere.",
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
    this._show = options.show ?? true;
    this._collection = undefined;

    // The area as a sphere or a box, for the intersection test
    /**
     * @type {BoundingSphere|undefined}
     * @private
     */
    this._sphere = undefined;
    /**
     * @type {{center: Cartesian3, axes: Cartesian3[], halfLengths: number[]}|undefined}
     * @private
     */
    this._box = undefined;
    if (storedArea instanceof BoundingSphere) {
      this._sphere = storedArea;
    } else {
      const obb =
        storedArea instanceof OrientedBoundingBox
          ? storedArea
          : OrientedBoundingBox.fromRectangle(
              storedArea.rectangle,
              storedArea.minimumHeight,
              storedArea.maximumHeight,
              Ellipsoid.default,
            );
      this._box = computeBox(obb, true, createBox());
    }
  }

  /**
   * Creates an area that selects tiles by their geometric error. Pass either
   * <code>geometricError</code> for a fixed level of detail, or both
   * <code>minimumGeometricError</code> and <code>maximumGeometricError</code>
   * for a range.
   * <p>
   * The bounds are compared with the tile's geometric error after it is scaled
   * by the tile's transform and the tileset's model matrix.
   * </p>
   *
   * @param {Cesium3DTilesetAreaSelectionGeometricErrorOptions} options
   * @returns {Cesium3DTilesetAreaSelection} The new area.
   * @exception {DeveloperError} Either options.geometricError or both options.minimumGeometricError and options.maximumGeometricError are required.
   * @exception {DeveloperError} Each geometric error must be a number greater than or equal to 0.
   * @exception {DeveloperError} options.minimumGeometricError must be less than or equal to options.maximumGeometricError.
   *
   * @example
   * const areaSelection = Cesium.Cesium3DTilesetAreaSelection.fromGeometricError({
   *   area: {
   *     rectangle: Cesium.Rectangle.fromDegrees(-75.2, 39.9, -75.1, 40.0),
   *     minimumHeight: 0.0,
   *     maximumHeight: 500.0,
   *   },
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
      checkGeometricError(options.geometricError, "geometricError");
    } else {
      checkGeometricError(
        options.minimumGeometricError,
        "minimumGeometricError",
      );
      checkGeometricError(
        options.maximumGeometricError,
        "maximumGeometricError",
      );
      if (options.minimumGeometricError > options.maximumGeometricError) {
        throw new DeveloperError(
          "options.minimumGeometricError must be less than or equal to options.maximumGeometricError.",
        );
      }
    }

    return new Cesium3DTilesetAreaSelection({
      area: options.area,
      show: options.show,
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
   * Creates an area that selects tiles by their depth in the tree. Pass either
   * <code>depth</code> for a fixed level of detail, or both
   * <code>minimumDepth</code> and <code>maximumDepth</code> for a range.
   * <p>
   * The tileset root is at depth 0, and each level of children adds 1. Depth
   * does not restart inside an external tileset. If the root has no content,
   * as in many tilesets, an area that stops at depth 0 draws nothing. Note that
   * <code>minimumDepth</code> is the coarse end of the range and
   * <code>maximumDepth</code> the fine end, the reverse of
   * {@link Cesium3DTilesetAreaSelection.fromGeometricError}.
   * </p>
   *
   * @param {Cesium3DTilesetAreaSelectionDepthOptions} options
   * @returns {Cesium3DTilesetAreaSelection} The new area.
   * @exception {DeveloperError} Either options.depth or both options.minimumDepth and options.maximumDepth are required.
   * @exception {DeveloperError} Each depth must be an integer greater than or equal to 0.
   * @exception {DeveloperError} options.minimumDepth must be less than or equal to options.maximumDepth.
   *
   * @example
   * const areaSelection = Cesium.Cesium3DTilesetAreaSelection.fromDepth({
   *   area: {
   *     rectangle: Cesium.Rectangle.fromDegrees(-75.2, 39.9, -75.1, 40.0),
   *   },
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
    return new Cesium3DTilesetAreaSelection({
      area: options.area,
      show: options.show,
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
      const distanceSquared =
        testVolume instanceof BoundingSphere
          ? BoundingSphere.distanceSquaredTo(testVolume, sphere.center)
          : boxDistanceSquaredTo(
              computeBox(testVolume, false, scratchTileBox),
              sphere.center,
            );
      return distanceSquared < sphere.radius * sphere.radius;
    }

    const box = this._box;
    if (testVolume instanceof BoundingSphere) {
      const radius = testVolume.radius;
      return boxDistanceSquaredTo(box, testVolume.center) < radius * radius;
    }
    return boxesIntersect(box, computeBox(testVolume, false, scratchTileBox));
  }

  /**
   * The volume the area covers. A region has both heights set, using the
   * defaults when they were not given.
   * <p>
   * Do not modify the returned value: the volume used for the intersection
   * test is built once, when the area is created. To change the area, remove it from the collection
   * and add a new one.
   * </p>
   *
   * @type {Cesium3DTilesetAreaSelectionRegion|OrientedBoundingBox|BoundingSphere}
   * @readonly
   */
  get area() {
    return this._area;
  }

  /**
   * The function that returns how coarse a tile is. Larger values mean coarser.
   *
   * @type {Cesium3DTilesetAreaSelectionMeasureCallback}
   * @readonly
   */
  get measure() {
    return this._measure;
  }

  /**
   * The fine bound of the level-of-detail range. Tiles at or below this measure are not refined.
   *
   * @type {number}
   * @readonly
   */
  get minimumMeasure() {
    return this._minimumMeasure;
  }

  /**
   * The coarse bound of the level-of-detail range. Tiles above this measure are always refined.
   *
   * @type {number}
   * @readonly
   */
  get maximumMeasure() {
    return this._maximumMeasure;
  }

  /**
   * Whether the area is active.
   *
   * @type {boolean}
   * @default true
   */
  get show() {
    return this._show;
  }

  set show(value) {
    this._show = value;
    this._collection?._markDirty();
  }
}

export default Cesium3DTilesetAreaSelection;
