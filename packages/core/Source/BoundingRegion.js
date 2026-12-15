// @ts-check

import defined from "./defined.js";
import Rectangle from "./Rectangle.js";

/**
 * A region defined by a rectangle of longitude and latitude, and a minimum and
 * a maximum height.
 *
 * @see Rectangle
 * @see Ellipsoid
 *
 * @example
 * const region = new Cesium.BoundingRegion(
 *   Cesium.Rectangle.fromDegrees(-105.0, 39.5, -104.5, 40.0),
 *   1500.0,
 *   2000.0,
 * );
 */
class BoundingRegion {
  /**
   * @param {Rectangle} [rectangle=new Rectangle()] The rectangle, in radians.
   * @param {number} [minimumHeight=0.0] The minimum height, in meters, above the ellipsoid.
   * @param {number} [maximumHeight=0.0] The maximum height, in meters, above the ellipsoid.
   */
  constructor(rectangle, minimumHeight, maximumHeight) {
    /**
     * The rectangle, in radians.
     * @type {Rectangle}
     * @default new Rectangle()
     */
    this.rectangle = Rectangle.clone(rectangle) ?? new Rectangle();

    /**
     * The minimum height, in meters, above the ellipsoid.
     * @type {number}
     * @default 0.0
     */
    this.minimumHeight = minimumHeight ?? 0.0;

    /**
     * The maximum height, in meters, above the ellipsoid.
     * @type {number}
     * @default 0.0
     */
    this.maximumHeight = maximumHeight ?? 0.0;
  }

  /**
   * Duplicates a BoundingRegion instance.
   *
   * @param {BoundingRegion} region The bounding region to duplicate.
   * @param {BoundingRegion} [result] The object onto which to store the result.
   * @returns {BoundingRegion} The modified result parameter or a new BoundingRegion instance if none was provided. (Returns undefined if region is undefined)
   */
  static clone(region, result) {
    if (!defined(region)) {
      return undefined;
    }

    if (!defined(result)) {
      return new BoundingRegion(
        region.rectangle,
        region.minimumHeight,
        region.maximumHeight,
      );
    }

    result.rectangle = Rectangle.clone(region.rectangle, result.rectangle);
    result.minimumHeight = region.minimumHeight;
    result.maximumHeight = region.maximumHeight;
    return result;
  }

  /**
   * Compares the provided BoundingRegion componentwise and returns
   * <code>true</code> if they are equal, <code>false</code> otherwise.
   *
   * @param {BoundingRegion} [left] The first BoundingRegion.
   * @param {BoundingRegion} [right] The second BoundingRegion.
   * @returns {boolean} <code>true</code> if left and right are equal, <code>false</code> otherwise.
   */
  static equals(left, right) {
    return (
      left === right ||
      (defined(left) &&
        defined(right) &&
        Rectangle.equals(left.rectangle, right.rectangle) &&
        left.minimumHeight === right.minimumHeight &&
        left.maximumHeight === right.maximumHeight)
    );
  }

  /**
   * Compares this BoundingRegion against the provided BoundingRegion componentwise and returns
   * <code>true</code> if they are equal, <code>false</code> otherwise.
   *
   * @param {BoundingRegion} [right] The right hand side BoundingRegion.
   * @returns {boolean} <code>true</code> if they are equal, <code>false</code> otherwise.
   */
  equals(right) {
    return BoundingRegion.equals(this, right);
  }

  /**
   * Duplicates this BoundingRegion instance.
   *
   * @param {BoundingRegion} [result] The object onto which to store the result.
   * @returns {BoundingRegion} The modified result parameter or a new BoundingRegion instance if none was provided.
   */
  clone(result) {
    return BoundingRegion.clone(this, result);
  }
}

export default BoundingRegion;
