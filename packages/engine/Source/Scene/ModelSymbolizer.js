// @ts-check

import { Cartesian3, DeveloperError } from "@cesium/core";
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
 * @property {number|string} [size] Largest dimension of each model's bounding box, in <code>sizeUnits</code>, before <code>scale</code> applies. When undefined, each model is drawn in its own units.
 * @property {"meters"} [sizeUnits="meters"] Unit of <code>size</code>.
 * @property {number|string} [heading=0.0] Heading of each model, in radians, as in {@link HeadingPitchRoll#heading}.
 * @property {number|string} [pitch=0.0] Pitch of each model, in radians, as in {@link HeadingPitchRoll#pitch}.
 * @property {number|string} [roll=0.0] Roll of each model, in radians, as in {@link HeadingPitchRoll#roll}.
 * @property {Cartesian3|string} [forward] Direction the front of each model points along, in the local east-north-up frame at its point, or an expression evaluating to a <code>vec3</code>. When defined, <code>heading</code> and <code>pitch</code> are ignored.
 * @property {Cartesian3|string} [offset=Cartesian3.ZERO] Translation of each model from its point, in meters in the local east-north-up frame, or an expression evaluating to a <code>vec3</code>.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * Draws point features as glTF models. Features that reference the same
 * model are drawn with GPU instancing. Each property is either one value for
 * every feature, or an expression in the
 * {@link https://github.com/CesiumGS/3d-tiles/tree/main/specification/Styling|3D Tiles Styling language}
 * evaluated for each feature.
 *
 * <p>Each model is oriented in the local east-north-up frame at its feature,
 * and faces east at zero heading. Models of features loaded from 3D Tiles or
 * Mapbox Vector Tiles use the glTF up and forward axes of the tileset, Y-up
 * and X-forward by default; other models use the glTF defaults of
 * {@link Model}, Y-up and Z-forward.</p>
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
     * @type {number|string|undefined}
     * @private
     */
    this._size = options.size;

    const sizeUnits = options.sizeUnits ?? "meters";
    //>>includeStart('debug', pragmas.debug);
    if (sizeUnits !== "meters") {
      throw new DeveloperError('options.sizeUnits must be "meters".');
    }
    //>>includeEnd('debug');

    /**
     * @type {"meters"}
     * @private
     */
    this._sizeUnits = sizeUnits;

    /**
     * @type {number|string}
     * @private
     */
    this._heading = options.heading ?? 0.0;

    /**
     * @type {number|string}
     * @private
     */
    this._pitch = options.pitch ?? 0.0;

    /**
     * @type {number|string}
     * @private
     */
    this._roll = options.roll ?? 0.0;

    /**
     * @type {Cartesian3|string|undefined}
     * @private
     */
    this._forward = options.forward;

    /**
     * @type {Cartesian3|string}
     * @private
     */
    this._offset = options.offset ?? Cartesian3.ZERO;

    this._primitiveOptions = {
      url:
        this._url instanceof Resource
          ? this._url
          : Symbolizer._createStringStyle(this._url),
      scale: Symbolizer._createNumberStyle(this._scale, 1.0),
      size: Symbolizer._createNumberStyle(this._size, undefined),
      heading: Symbolizer._createNumberStyle(this._heading, 0.0),
      pitch: Symbolizer._createNumberStyle(this._pitch, 0.0),
      roll: Symbolizer._createNumberStyle(this._roll, 0.0),
      forward: Symbolizer._createCartesian3Style(this._forward, undefined),
      offset: Symbolizer._createCartesian3Style(this._offset, Cartesian3.ZERO),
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
   * Largest dimension of each model's bounding box, before
   * {@link ModelSymbolizer#scale} applies.
   * @type {number|string|undefined}
   * @readonly
   */
  get size() {
    return this._size;
  }

  /**
   * Unit of {@link ModelSymbolizer#size}.
   * @type {"meters"}
   * @readonly
   */
  get sizeUnits() {
    return this._sizeUnits;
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
   * Pitch of each model, in radians.
   * @type {number|string}
   * @readonly
   */
  get pitch() {
    return this._pitch;
  }

  /**
   * Roll of each model, in radians.
   * @type {number|string}
   * @readonly
   */
  get roll() {
    return this._roll;
  }

  /**
   * Direction the front of each model points along, in the local
   * east-north-up frame. When defined, {@link ModelSymbolizer#heading} and
   * {@link ModelSymbolizer#pitch} are ignored.
   * @type {Cartesian3|string|undefined}
   * @readonly
   */
  get forward() {
    return this._forward;
  }

  /**
   * Translation of each model from its point, in meters in the local
   * east-north-up frame.
   * @type {Cartesian3|string}
   * @readonly
   */
  get offset() {
    return this._offset;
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
