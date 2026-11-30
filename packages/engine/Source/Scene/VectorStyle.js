// @ts-check

import { Check, defined } from "@cesium/core";

/** @import BlendOption from "./BlendOption.js"; */
/** @import BufferPrimitive from "./BufferPrimitive.js"; */
/** @import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js"; */
/** @import CircleSymbolizer from "./CircleSymbolizer.js"; */
/** @import VectorPrimitive from "./VectorPrimitive.js"; */
/** @import VectorStyleRule from "./VectorStyleRule.js"; */

/**
 * @typedef {object} VectorStyleOptions
 * @property {VectorStyleRule[]} [rules] The rules of the style, in order.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * An ordered list of {@link VectorStyleRule} instances that decides how vector
 * features are drawn. Each feature is drawn by the first rule whose condition
 * it matches; features that match no rule are not drawn. Expressions read the
 * properties of each primitive's {@link BufferPrimitive#pickObject}, such as a
 * {@link Cesium3DTileFeature}.
 *
 * @example
 * const style = new Cesium.VectorStyle();
 * style.addRule(
 *   new Cesium.VectorStyleRule({
 *     condition: "${population} > 1000000",
 *     symbolizers: [
 *       new Cesium.CircleSymbolizer({ radius: 10, color: "color('red')" }),
 *     ],
 *   }),
 * );
 * style.addRule(
 *   new Cesium.VectorStyleRule({
 *     symbolizers: [
 *       new Cesium.CircleSymbolizer({ radius: 3, color: Cesium.Color.GRAY }),
 *     ],
 *   }),
 * );
 *
 * for (const primitive of style.createPrimitives(collection)) {
 *   viewer.scene.primitives.add(primitive);
 * }
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see VectorStyleRule
 */
class VectorStyle {
  /**
   * @param {VectorStyleOptions} [options]
   */
  constructor(options = {}) {
    /**
     * @type {VectorStyleRule[]}
     * @private
     */
    this._rules = [...(options.rules ?? [])];
  }

  /**
   * The rules of the style, in order.
   *
   * @type {VectorStyleRule[]}
   * @readonly
   */
  get rules() {
    return this._rules;
  }

  /**
   * Adds a rule after the existing rules. Primitives already created by the
   * style are not affected.
   *
   * @param {VectorStyleRule} rule The rule to add.
   */
  addRule(rule) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("rule", rule);
    //>>includeEnd('debug');

    this._rules.push(rule);
  }

  /**
   * Creates the vector primitives that draw a collection with this style. The
   * symbolizers of the same type and blending mode at the same position in
   * their rules share one vector primitive, so the number of primitives does
   * not grow with the number of rules. The primitives are not added to the
   * scene.
   *
   * @param {BufferPrimitiveCollection<BufferPrimitive>} collection The primitives to draw.
   * @returns {VectorPrimitive[]} The created vector primitives, in drawing order.
   */
  createPrimitives(collection) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("collection", collection);
    //>>includeEnd('debug');

    const rules = [...this._rules];
    const matchRule = (/** @type {*} */ feature) =>
      rules.findIndex((rule) => rule._matches(feature));

    // Batches are ordered by symbolizer position, so each rule keeps its own symbolizer order.
    /** @type {Array<{type: typeof CircleSymbolizer, position: number, blendOption: BlendOption, symbolizersByRule: Map<number, CircleSymbolizer>}>} */
    const batches = [];
    for (let i = 0; i < rules.length; i++) {
      const symbolizers = rules[i].symbolizers;
      for (let j = 0; j < symbolizers.length; j++) {
        const symbolizer = symbolizers[j];
        const type = /** @type {typeof CircleSymbolizer} */ (
          symbolizer.constructor
        );
        const blendOption = symbolizer.blendOption;
        let batch = batches.find(
          (b) =>
            b.type === type &&
            b.position === j &&
            b.blendOption === blendOption,
        );
        if (!defined(batch)) {
          batch = {
            type,
            position: j,
            blendOption,
            symbolizersByRule: new Map(),
          };
          batches.push(batch);
        }
        batch.symbolizersByRule.set(i, symbolizer);
      }
    }

    const primitives = [];
    const sortedBatches = batches.sort((a, b) => a.position - b.position);
    for (const { type, symbolizersByRule } of sortedBatches) {
      const drawsAll = symbolizersByRule.has(0) && rules[0].condition === true;
      const primitive = type._createPrimitive(
        collection,
        symbolizersByRule,
        matchRule,
        drawsAll,
      );
      if (defined(primitive)) {
        primitives.push(primitive);
      }
    }
    return primitives;
  }
}

export default VectorStyle;
