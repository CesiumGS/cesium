// @ts-check

import {
  Cartesian3,
  Color,
  DeveloperError,
  oneTimeWarning,
} from "@cesium/core";
import Expression from "./Expression.js";

/** @import BlendOption from "./BlendOption.js"; */
/** @import BufferPrimitive from "./BufferPrimitive.js"; */
/** @import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js"; */
/** @import VectorPrimitive from "./VectorPrimitive.js"; */

/**
 * Decides how the features selected by a {@link VectorStyleRule} are drawn.
 * Each visual property is either one value for every feature, or an
 * expression in the {@link https://github.com/CesiumGS/3d-tiles/tree/main/specification/Styling|3D Tiles Styling language}
 * evaluated for each feature.
 *
 * @abstract
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see CircleSymbolizer
 * @see ModelSymbolizer
 */
class Symbolizer {
  constructor() {
    /**
     * Visual properties, each a value or a per-primitive callback. Shared by
     * every primitive the symbolizer creates, so expressions are parsed once.
     * @type {Record<string, *>}
     * @protected
     * @ignore
     */
    this._primitiveOptions = {};
  }

  /**
   * Creates one vector primitive that draws the collection for several rules
   * whose symbolizers are of this type, or returns undefined if the collection
   * holds geometry the symbolizer does not draw. Each feature is drawn with
   * the symbolizer of the rule it matches.
   *
   * @param {BufferPrimitiveCollection<BufferPrimitive>} collection
   * @param {Map<number, Symbolizer>} symbolizersByRule The symbolizer of each rule index.
   * @param {function(*): number} matchRule Returns the index of the rule a feature matches, or -1.
   * @param {boolean} drawsAll Whether every feature matches one of the rules.
   * @param {BlendOption} blendOption
   * @returns {VectorPrimitive|undefined}
   * @abstract
   * @ignore
   */
  _createPrimitive(
    collection,
    symbolizersByRule,
    matchRule,
    drawsAll,
    blendOption,
  ) {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Returns the visual properties and filter of a vector primitive that draws
   * each feature with the symbolizer of the rule it matches.
   *
   * @param {Map<number, Symbolizer>} symbolizersByRule The symbolizer of each rule index.
   * @param {function(*): number} matchRule Returns the index of the rule a feature matches, or -1.
   * @param {boolean} drawsAll Whether every feature matches one of the rules.
   * @returns {*} The visual properties, keyed as in the primitive options of the symbolizers, and a <code>filter</code>.
   * @protected
   * @ignore
   */
  static _createPrimitiveOptions(symbolizersByRule, matchRule, drawsAll) {
    // Every feature matches rule 0 when it draws all, so only its symbolizer is used.
    const symbolizers = drawsAll
      ? [/** @type {Symbolizer} */ (symbolizersByRule.get(0))]
      : [...symbolizersByRule.values()];
    const fallback = symbolizers[0];
    const getSymbolizer = (/** @type {BufferPrimitive} */ primitive) =>
      symbolizersByRule.get(matchRule(primitive.pickObject)) ?? fallback;

    /** @type {Record<string, *>} */
    const options = {};
    for (const [name, value] of Object.entries(fallback._primitiveOptions)) {
      const shared = symbolizers.every((symbolizer) =>
        stylesEqual(symbolizer._primitiveOptions[name], value),
      );
      options[name] = shared
        ? value
        : (/** @type {BufferPrimitive} */ primitive) => {
            const style = getSymbolizer(primitive)._primitiveOptions[name];
            return typeof style === "function" ? style(primitive) : style;
          };
    }
    options.filter = drawsAll
      ? undefined
      : (/** @type {BufferPrimitive} */ primitive) =>
          symbolizersByRule.has(matchRule(primitive.pickObject));
    return options;
  }

  /**
   * @param {number|string|undefined} value A number, or an expression.
   * @param {number|undefined} defaultValue Used for features the expression does not evaluate to a number for.
   * @returns {number|undefined|function(BufferPrimitive): (number|undefined)}
   * @protected
   * @ignore
   */
  static _createNumberStyle(value, defaultValue) {
    if (typeof value !== "string") {
      return value;
    }

    const expression = new Expression(value);
    return (primitive) => {
      const result = expression.evaluate(primitive.pickObject);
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
   * @param {Color|string} value A color, or an expression.
   * @param {Color} defaultValue Used for features the expression does not evaluate to a color for.
   * @returns {Color|function(BufferPrimitive): Color}
   * @protected
   * @ignore
   */
  static _createColorStyle(value, defaultValue) {
    if (typeof value !== "string") {
      return value;
    }

    const expression = new Expression(value);
    const result = new Color();
    return (primitive) => {
      if (expression.evaluate(primitive.pickObject, result) instanceof Color) {
        return result;
      }
      oneTimeWarning(
        `vector-style-color-${value}`,
        `Expression "${value}" did not evaluate to a color for a feature; using ${defaultValue.toCssColorString()}.`,
      );
      return defaultValue;
    };
  }

  /**
   * @param {Cartesian3|string|undefined} value A vector, or an expression evaluating to a <code>vec3</code>.
   * @param {Cartesian3|undefined} defaultValue Used for features the expression does not evaluate to a vector for.
   * @returns {Cartesian3|undefined|function(BufferPrimitive): (Cartesian3|undefined)}
   * @protected
   * @ignore
   */
  static _createCartesian3Style(value, defaultValue) {
    if (typeof value !== "string") {
      return value;
    }

    const expression = new Expression(value);
    const result = new Cartesian3();
    return (primitive) => {
      if (
        expression.evaluate(primitive.pickObject, result) instanceof Cartesian3
      ) {
        return result;
      }
      oneTimeWarning(
        `vector-style-vec3-${value}`,
        `Expression "${value}" did not evaluate to a vec3 for a feature; using ${defaultValue}.`,
      );
      return defaultValue;
    };
  }

  /**
   * @param {string} value An expression.
   * @returns {function(BufferPrimitive): (string|undefined)} Undefined for features the expression does not evaluate to a non-empty string for.
   * @protected
   * @ignore
   */
  static _createStringStyle(value) {
    const expression = new Expression(value);
    return (primitive) => {
      const result = expression.evaluate(primitive.pickObject);
      return typeof result === "string" && result !== "" ? result : undefined;
    };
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

export default Symbolizer;
