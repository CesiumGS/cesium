// @ts-check

import { Check } from "@cesium/core";
import BlendOption from "./BlendOption.js";

/** @import CircleSymbolizer from "./CircleSymbolizer.js"; */

/**
 * @typedef {object} SymbologyLayerOptions
 * @property {CircleSymbolizer[]} symbolizers How the features selected by the rule are drawn, in drawing order.
 * @property {string} [name] The name of the layer. Layers of different rules share a primitive only when their names match, so each distinct name adds a draw call.
 * @property {number} [zIndex=0] The drawing order of the layer. Layers with a higher zIndex are drawn above layers with a lower one; layers of a rule with the same zIndex are drawn in declaration order. Layers of different rules with the same zIndex, name, and blending mode are drawn together, in the order of their features in the collection. The zIndex also offsets the depth of the layer, so it is drawn above coincident or nearly coincident geometry with a lower zIndex, including that of other styles; geometry at clearly different depths is drawn nearest on top. With order-independent translucency, zIndex does not order features drawn translucent: all features with {@link BlendOption.TRANSLUCENT}, and those with an alpha below 1 with {@link BlendOption.OPAQUE_AND_TRANSLUCENT}.
 * @property {BlendOption} [blendOption=BlendOption.OPAQUE_AND_TRANSLUCENT] Determines how the layer is blended with the scene. With {@link BlendOption.OPAQUE_AND_TRANSLUCENT}, each feature is drawn opaque or translucent according to its alpha, which takes two draw calls; when every feature is opaque or every feature is translucent, {@link BlendOption.OPAQUE} or {@link BlendOption.TRANSLUCENT} takes one.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * The symbolizers of a {@link VectorStyleRule} drawn at one level of a
 * {@link VectorStyle}. Layers of all rules are drawn in order of
 * {@link SymbologyLayer#zIndex}, so related layers of different rules, such
 * as icons and labels, can be ordered without reordering the rules. The order
 * decides which layer is on top only where layers are drawn at the same or
 * nearly the same depth.
 *
 * @example
 * // Labels are drawn above icons at the same position, whichever rule draws them.
 * const style = new Cesium.VectorStyle({
 *   rules: [
 *     new Cesium.VectorStyleRule({
 *       condition: "${type} === 'poi'",
 *       symbologyLayers: [
 *         new Cesium.SymbologyLayer({
 *           symbolizers: [poiIcon],
 *         }),
 *         new Cesium.SymbologyLayer({
 *           zIndex: 1,
 *           symbolizers: [poiLabel],
 *         }),
 *       ],
 *     }),
 *     new Cesium.VectorStyleRule({
 *       condition: "${type} === 'transit'",
 *       symbologyLayers: [
 *         new Cesium.SymbologyLayer({
 *           symbolizers: [transitIcon],
 *         }),
 *         new Cesium.SymbologyLayer({
 *           zIndex: 1,
 *           symbolizers: [transitLabel],
 *         }),
 *       ],
 *     }),
 *   ],
 * });
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see VectorStyle
 * @see VectorStyleRule
 */
class SymbologyLayer {
  /**
   * @param {SymbologyLayerOptions} options
   */
  constructor(options) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options", options);
    Check.defined("options.symbolizers", options.symbolizers);
    //>>includeEnd('debug');

    /**
     * @type {CircleSymbolizer[]}
     * @private
     */
    this._symbolizers = [...options.symbolizers];

    /**
     * @type {string|undefined}
     * @private
     */
    this._name = options.name;

    /**
     * @type {number}
     * @private
     */
    this._zIndex = options.zIndex ?? 0;

    /**
     * @type {BlendOption}
     * @private
     */
    this._blendOption =
      options.blendOption ?? BlendOption.OPAQUE_AND_TRANSLUCENT;
  }

  /**
   * How the features selected by the rule are drawn, in drawing order.
   *
   * @type {CircleSymbolizer[]}
   * @readonly
   */
  get symbolizers() {
    return this._symbolizers;
  }

  /**
   * The name of the layer. Layers of different rules share a primitive only
   * when their names match, so each distinct name adds a draw call.
   *
   * @type {string|undefined}
   * @readonly
   */
  get name() {
    return this._name;
  }

  /**
   * The drawing order of the layer. Higher values are drawn above lower ones,
   * and offset the depth of the layer so it is drawn above coincident or nearly
   * coincident geometry with a lower zIndex. Geometry at clearly different
   * depths is drawn nearest on top. With order-independent translucency,
   * zIndex does not order features drawn translucent: all features with
   * {@link BlendOption.TRANSLUCENT}, and those with an alpha below 1 with
   * {@link BlendOption.OPAQUE_AND_TRANSLUCENT}.
   *
   * @type {number}
   * @readonly
   */
  get zIndex() {
    return this._zIndex;
  }

  /**
   * Determines how the layer is blended with the scene. With
   * {@link BlendOption.OPAQUE_AND_TRANSLUCENT}, each feature is drawn opaque or
   * translucent according to its alpha, which takes two draw calls; when every
   * feature is opaque or every feature is translucent,
   * {@link BlendOption.OPAQUE} or {@link BlendOption.TRANSLUCENT} takes one.
   *
   * @type {BlendOption}
   * @readonly
   * @default BlendOption.OPAQUE_AND_TRANSLUCENT
   */
  get blendOption() {
    return this._blendOption;
  }
}

export default SymbologyLayer;
