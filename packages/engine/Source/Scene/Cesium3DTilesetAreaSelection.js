// @ts-check

import {
  BoundingSphere,
  Cartesian3,
  Cartesian4,
  CullingVolume,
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
 * Creates six inward-facing planes, one per face of an oriented bounding box.
 * A box with one zero-length axis is flat: the two planes for that axis sit at
 * the center, so the volume is a thin sheet.
 *
 * @param {OrientedBoundingBox} obb The box.
 * @returns {CullingVolume} The culling volume.
 * @exception {DeveloperError} options.area must not be flat in more than one direction.
 * @private
 */
function createCullingVolumeFromOrientedBoundingBox(obb) {
  const halfAxes = obb.halfAxes;
  const center = obb.center;
  const planes = [];

  const axes = [];
  let flatIndex = -1;
  for (let i = 0; i < 3; ++i) {
    const axis = Matrix3.getColumn(halfAxes, i, new Cartesian3());
    if (Cartesian3.magnitude(axis) < CesiumMath.EPSILON10) {
      if (flatIndex !== -1) {
        throw new DeveloperError(
          "options.area must not be flat in more than one direction.",
        );
      }
      flatIndex = i;
    }
    axes.push(axis);
  }

  // A flat box: the normal of the flat axis is perpendicular to the other two
  let flatNormal;
  if (flatIndex !== -1) {
    flatNormal = Cartesian3.cross(
      axes[(flatIndex + 1) % 3],
      axes[(flatIndex + 2) % 3],
      new Cartesian3(),
    );
    if (Cartesian3.magnitude(flatNormal) < CesiumMath.EPSILON10) {
      // The other two axes are parallel, so the box is a line
      throw new DeveloperError(
        "options.area must not be flat in more than one direction.",
      );
    }
    Cartesian3.normalize(flatNormal, flatNormal);
  }

  for (let i = 0; i < 3; ++i) {
    const axis = axes[i];
    const normal =
      i === flatIndex
        ? Cartesian3.clone(flatNormal, new Cartesian3())
        : Cartesian3.normalize(axis, new Cartesian3());
    const flipped = Cartesian3.negate(normal, new Cartesian3());

    const point0 = Cartesian3.subtract(center, axis, new Cartesian3());
    const point1 = Cartesian3.add(center, axis, new Cartesian3());

    const w0 = -Cartesian3.dot(normal, point0);
    const w1 = -Cartesian3.dot(flipped, point1);

    const plane0 = new Cartesian4(normal.x, normal.y, normal.z, w0);
    const plane1 = new Cartesian4(flipped.x, flipped.y, flipped.z, w1);

    planes.push(plane0);
    planes.push(plane1);
  }

  return new CullingVolume(planes);
}

/**
 * Creates the planes that bound an area.
 *
 * @param {Cesium3DTilesetAreaSelectionRegion|OrientedBoundingBox|BoundingSphere} area The area. A region has both heights set.
 * @returns {CullingVolume} The culling volume.
 * @private
 */
function createCullingVolume(area) {
  if (area instanceof BoundingSphere) {
    return CullingVolume.fromBoundingSphere(area);
  }
  if (area instanceof OrientedBoundingBox) {
    return createCullingVolumeFromOrientedBoundingBox(area);
  }

  const obb = OrientedBoundingBox.fromRectangle(
    area.rectangle,
    area.minimumHeight,
    area.maximumHeight,
    Ellipsoid.default,
  );
  return createCullingVolumeFromOrientedBoundingBox(obb);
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
 * area when its bounding volume intersects the area's bounding planes, so the
 * test is conservative:
 * </p>
 * <ul>
 * <li>A sphere is tested as the box around it.</li>
 * <li>A region is tested as an oriented box around it, on the WGS84 ellipsoid.</li>
 * <li>A box with one zero-length axis is tested as a flat sheet through its center.</li>
 * </ul>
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

    this._cullingVolume = createCullingVolume(this._area);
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
   * The volume the area covers. A region has both heights set, using the
   * defaults when they were not given.
   * <p>
   * Do not modify the returned value: the area's planes are built once, when
   * the area is created. To change the area, remove it from the collection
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
