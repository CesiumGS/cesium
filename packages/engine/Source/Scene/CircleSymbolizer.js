// @ts-check

import { Color, defined, oneTimeWarning } from "@cesium/core";
import BlendOption from "./BlendOption.js";
import BufferPointCollection from "./BufferPointCollection.js";
import CircleVectorPrimitive from "./CircleVectorPrimitive.js";
import Expression from "./Expression.js";

/** @import BufferPoint from "./BufferPoint.js"; */
/** @import BufferPrimitive from "./BufferPrimitive.js"; */
/** @import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js"; */

/**
 * @typedef {object} CircleSymbolizerOptions
 * @property {number|string} [radius=5.0] Radius of each circle, in pixels.
 * @property {Color|string} [color=Color.WHITE] Fill color of each circle.
 * @property {Color|string} [outlineColor=Color.BLACK] Outline color of each circle.
 * @property {number|string} [outlineWidth=0.0] Outline width of each circle, in pixels.
 * @property {BlendOption} [blendOption=BlendOption.TRANSLUCENT] Determines how the circles are blended with the scene. Must be {@link BlendOption.OPAQUE} or {@link BlendOption.TRANSLUCENT}.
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
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see VectorStyleRule
 * @see CircleVectorPrimitive
 */
class CircleSymbolizer {
  /**
   * @param {CircleSymbolizerOptions} [options]
   */
  constructor(options = {}) {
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

    /**
     * @type {BlendOption}
     * @private
     */
    this._blendOption = options.blendOption ?? BlendOption.TRANSLUCENT;

    /**
     * Shared by every primitive the symbolizer creates, so expressions are parsed once.
     * @private
     */
    this._primitiveOptions = {
      radius: createNumberStyle(this._radius, 5.0),
      color: createColorStyle(this._color, Color.WHITE),
      outlineColor: createColorStyle(this._outlineColor, Color.BLACK),
      outlineWidth: createNumberStyle(this._outlineWidth, 0.0),
      blendOption: this._blendOption,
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
   * Determines how the circles are blended with the scene.
   * @type {BlendOption}
   * @readonly
   */
  get blendOption() {
    return this._blendOption;
  }

  /**
   * Creates one vector primitive that draws the collection for several rules
   * whose symbolizers are of this type, or returns undefined if the collection
   * does not hold points. Each point is drawn with the symbolizer of the rule
   * its feature matches.
   *
   * @param {BufferPrimitiveCollection<BufferPrimitive>} collection
   * @param {Map<number, CircleSymbolizer>} symbolizersByRule The symbolizer of each rule index.
   * @param {function(*): number} matchRule Returns the index of the rule a feature matches, or -1.
   * @param {boolean} drawsAll Whether every feature matches one of the rules.
   * @returns {CircleVectorPrimitive|undefined}
   * @ignore
   */
  _createPrimitive(collection, symbolizersByRule, matchRule, drawsAll) {
    if (!(collection instanceof BufferPointCollection)) {
      return undefined;
    }

    // Every feature matches rule 0 when it draws all, so only its symbolizer is used.
    const symbolizers = drawsAll
      ? [/** @type {CircleSymbolizer} */ (symbolizersByRule.get(0))]
      : [...symbolizersByRule.values()];
    const fallback = symbolizers[0];

    // The filter runs before the style callbacks for each point, so they reuse its match.
    /** @type {*} */
    let matchedFeature;
    /** @type {CircleSymbolizer|undefined} */
    let matchedSymbolizer;
    const filter = (/** @type {BufferPrimitive} */ point) => {
      matchedFeature = point.pickObject;
      matchedSymbolizer = symbolizersByRule.get(matchRule(matchedFeature));
      return defined(matchedSymbolizer);
    };
    const getSymbolizer = (/** @type {BufferPrimitive} */ point) =>
      (point.pickObject === matchedFeature ? matchedSymbolizer : undefined) ??
      symbolizersByRule.get(matchRule(point.pickObject)) ??
      fallback;

    /**
     * @param {"radius"|"color"|"outlineColor"|"outlineWidth"} name
     * @returns {*}
     */
    const createStyle = (name) => {
      const value = fallback._primitiveOptions[name];
      const shared = symbolizers.every((symbolizer) =>
        stylesEqual(symbolizer._primitiveOptions[name], value),
      );
      if (shared) {
        return value;
      }
      return (/** @type {BufferPoint} */ point) => {
        const style = getSymbolizer(point)._primitiveOptions[name];
        return typeof style === "function" ? style(point) : style;
      };
    };

    return new CircleVectorPrimitive({
      collection,
      radius: createStyle("radius"),
      color: createStyle("color"),
      outlineColor: createStyle("outlineColor"),
      outlineWidth: createStyle("outlineWidth"),
      blendOption: fallback._blendOption,
      filter: drawsAll ? undefined : filter,
    });
  }
}

/**
 * @param {*} a
 * @param {*} b
 * @returns {boolean}
 * @ignore
 */
function stylesEqual(a, b) {
  return a instanceof Color ? Color.equals(a, b) : a === b;
}

/**
 * @param {Color|string} value
 * @returns {Color|string}
 * @ignore
 */
function cloneColor(value) {
  return value instanceof Color ? Color.clone(value) : value;
}

/**
 * @param {number|string} value
 * @param {number} defaultValue Used for features the expression does not evaluate to a number for.
 * @returns {number|function(BufferPoint): number}
 * @ignore
 */
function createNumberStyle(value, defaultValue) {
  if (typeof value !== "string") {
    return value;
  }

  const expression = new Expression(value);
  return (point) => {
    const result = expression.evaluate(point.pickObject);
    if (Number.isFinite(result)) {
      return /** @type {number} */ (result);
    }
    oneTimeWarning(
      `vector-style-number-${value}`,
      `Expression "${value}" did not evaluate to a number for a feature; using ${defaultValue}.`,
    );
    return defaultValue;
  };
}

/**
 * @param {Color|string} value
 * @param {Color} defaultValue Used for features the expression does not evaluate to a color for.
 * @returns {Color|function(BufferPoint): Color}
 * @ignore
 */
function createColorStyle(value, defaultValue) {
  if (typeof value !== "string") {
    return value;
  }

  const expression = new Expression(value);
  const result = new Color();
  return (point) => {
    if (expression.evaluate(point.pickObject, result) instanceof Color) {
      return result;
    }
    oneTimeWarning(
      `vector-style-color-${value}`,
      `Expression "${value}" did not evaluate to a color for a feature; using ${defaultValue.toCssColorString()}.`,
    );
    return defaultValue;
  };
}

export default CircleSymbolizer;
