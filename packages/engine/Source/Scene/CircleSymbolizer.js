// @ts-check

import { Color } from "@cesium/core";
import BufferPointCollection from "./BufferPointCollection.js";
import CircleVectorPrimitive from "./CircleVectorPrimitive.js";
import Symbolizer from "./Symbolizer.js";

/** @import BlendOption from "./BlendOption.js"; */
/** @import BufferPrimitive from "./BufferPrimitive.js"; */
/** @import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js"; */

/**
 * @typedef {object} CircleSymbolizerOptions
 * @property {number|string} [radius=5.0] Radius of each circle, in pixels.
 * @property {Color|string} [color=Color.WHITE] Fill color of each circle.
 * @property {Color|string} [outlineColor=Color.BLACK] Outline color of each circle.
 * @property {number|string} [outlineWidth=0.0] Outline width of each circle, in pixels.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * Draws point features as screen-space circles with a fill and an outline.
 * Each visual property is either one value for every feature, or an
 * expression in the {@link https://github.com/CesiumGS/3d-tiles/tree/main/specification/Styling|3D Tiles Styling language}
 * evaluated for each feature. Features an expression does not evaluate to a
 * valid value for use the property's default value.
 *
 * @example
 * const symbolizer = new Cesium.CircleSymbolizer({
 *   radius: "${population} / 100000",
 *   color: "color('red')",
 *   outlineColor: Cesium.Color.WHITE,
 *   outlineWidth: 1,
 * });
 *
 * @extends Symbolizer
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see VectorStyleRule
 * @see CircleVectorPrimitive
 */
class CircleSymbolizer extends Symbolizer {
  /**
   * @param {CircleSymbolizerOptions} [options]
   */
  constructor(options = {}) {
    super();

    /**
     * @type {number|string}
     * @private
     */
    this._radius = options.radius ?? 5.0;

    /**
     * @type {Color|string}
     * @private
     */
    this._color = cloneColor(options.color ?? Color.WHITE);

    /**
     * @type {Color|string}
     * @private
     */
    this._outlineColor = cloneColor(options.outlineColor ?? Color.BLACK);

    /**
     * @type {number|string}
     * @private
     */
    this._outlineWidth = options.outlineWidth ?? 0.0;

    this._primitiveOptions = {
      radius: Symbolizer._createNumberStyle(this._radius, 5.0),
      color: Symbolizer._createColorStyle(this._color, Color.WHITE),
      outlineColor: Symbolizer._createColorStyle(
        this._outlineColor,
        Color.BLACK,
      ),
      outlineWidth: Symbolizer._createNumberStyle(this._outlineWidth, 0.0),
    };
  }

  /**
   * Radius of each circle, in pixels.
   * @type {number|string}
   * @readonly
   */
  get radius() {
    return this._radius;
  }

  /**
   * Fill color of each circle.
   * @type {Color|string}
   * @readonly
   */
  get color() {
    return this._color;
  }

  /**
   * Outline color of each circle.
   * @type {Color|string}
   * @readonly
   */
  get outlineColor() {
    return this._outlineColor;
  }

  /**
   * Outline width of each circle, in pixels.
   * @type {number|string}
   * @readonly
   */
  get outlineWidth() {
    return this._outlineWidth;
  }

  /**
   * @param {BufferPrimitiveCollection<BufferPrimitive>} collection
   * @param {Map<number, Symbolizer>} symbolizersByRule
   * @param {function(*): number} matchRule
   * @param {boolean} drawsAll
   * @param {BlendOption} blendOption
   * @returns {CircleVectorPrimitive|undefined}
   * @override
   * @ignore
   */
  _createPrimitive(
    collection,
    symbolizersByRule,
    matchRule,
    drawsAll,
    blendOption,
  ) {
    if (!(collection instanceof BufferPointCollection)) {
      return undefined;
    }

    return new CircleVectorPrimitive({
      collection,
      ...Symbolizer._createPrimitiveOptions(
        symbolizersByRule,
        matchRule,
        drawsAll,
      ),
      blendOption,
    });
  }
}

/**
 * @param {Color|string} value
 * @returns {Color|string}
 * @ignore
 */
function cloneColor(value) {
  return value instanceof Color ? Color.clone(value) : value;
}

export default CircleSymbolizer;
