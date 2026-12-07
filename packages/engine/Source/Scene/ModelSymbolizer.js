// @ts-check

import Resource from "../Core/Resource.js";
import BufferPointCollection from "./BufferPointCollection.js";
import ModelVectorPrimitive from "./ModelVectorPrimitive.js";
import Symbolizer from "./Symbolizer.js";

/** @import BufferPrimitive from "./BufferPrimitive.js"; */
/** @import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js"; */

/**
 * @typedef {object} ModelSymbolizerOptions
 * @property {string|Resource} url The glTF model drawn at each point feature: a {@link Resource}, or an expression evaluating to its url, such as <code>"${model}"</code> or <code>"'tree.glb'"</code>. Features the expression does not evaluate to a non-empty string for are not drawn.
 * @property {number|string} [scale=1.0] Uniform scale of each model.
 * @property {number|string} [heading=0.0] Heading of each model, in radians, as in {@link HeadingPitchRoll#heading}.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * Draws point features as glTF models. Features that reference the same
 * model are drawn with GPU instancing. Each property is either one value for
 * every feature, or an expression in the
 * {@link https://github.com/CesiumGS/3d-tiles/tree/main/specification/Styling|3D Tiles Styling language}
 * evaluated for each feature.
 *
 * @example
 * const symbolizer = new Cesium.ModelSymbolizer({
 *   url: "${model}",
 *   heading: "radians(${heading})",
 * });
 *
 * @extends Symbolizer
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see VectorStyleRule
 * @see ModelVectorPrimitive
 */
class ModelSymbolizer extends Symbolizer {
  /**
   * @param {ModelSymbolizerOptions} options
   */
  constructor(options) {
    super();

    /**
     * @type {string|Resource}
     * @private
     */
    this._url = options.url;

    /**
     * @type {number|string}
     * @private
     */
    this._scale = options.scale ?? 1.0;

    /**
     * @type {number|string}
     * @private
     */
    this._heading = options.heading ?? 0.0;

    this._primitiveOptions = {
      url:
        this._url instanceof Resource
          ? this._url
          : Symbolizer._createStringStyle(this._url),
      scale: Symbolizer._createNumberStyle(this._scale, 1.0),
      heading: Symbolizer._createNumberStyle(this._heading, 0.0),
    };
  }

  /**
   * The glTF model drawn at each point feature.
   * @type {string|Resource}
   * @readonly
   */
  get url() {
    return this._url;
  }

  /**
   * Uniform scale of each model.
   * @type {number|string}
   * @readonly
   */
  get scale() {
    return this._scale;
  }

  /**
   * Heading of each model, in radians.
   * @type {number|string}
   * @readonly
   */
  get heading() {
    return this._heading;
  }

  /**
   * @param {BufferPrimitiveCollection<BufferPrimitive>} collection
   * @param {Map<number, Symbolizer>} symbolizersByRule
   * @param {function(*): number} matchRule
   * @param {boolean} drawsAll
   * @returns {ModelVectorPrimitive|undefined}
   * @override
   * @ignore
   */
  _createPrimitive(collection, symbolizersByRule, matchRule, drawsAll) {
    if (!(collection instanceof BufferPointCollection)) {
      return undefined;
    }

    return new ModelVectorPrimitive({
      collection,
      ...Symbolizer._createPrimitiveOptions(
        symbolizersByRule,
        matchRule,
        drawsAll,
      ),
    });
  }
}

export default ModelSymbolizer;
