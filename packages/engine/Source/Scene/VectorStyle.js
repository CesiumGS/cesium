// @ts-check

import { Check, defined } from "@cesium/core";
import VectorPrimitiveGroup from "./VectorPrimitiveGroup.js";

/** @import BlendOption from "./BlendOption.js"; */
/** @import BufferPrimitive from "./BufferPrimitive.js"; */
/** @import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js"; */
/** @import CircleSymbolizer from "./CircleSymbolizer.js"; */
/** @import FeatureLayer from "./FeatureLayer.js"; */
/** @import SymbologyLayer from "./SymbologyLayer.js"; */
/** @import VectorPrimitive from "./VectorPrimitive.js"; */
/** @import VectorStyleRule from "./VectorStyleRule.js"; */

/**
 * @typedef {object} VectorStyleOptions
 * @property {VectorStyleRule[]} [rules] The rules of the style, in matching order.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * An ordered list of {@link VectorStyleRule} instances that decides how vector
 * features are drawn. Each feature is drawn by the first rule whose condition
 * it matches; features that match no rule are not drawn. The
 * {@link SymbologyLayer} instances of all rules are drawn in order of
 * {@link SymbologyLayer#zIndex}, then declaration order within a rule, which
 * decides which layer is on top where layers are drawn at the same or nearly
 * the same depth. Expressions read the
 * properties of each primitive's {@link BufferPrimitive#pickObject}, such as a
 * {@link Cesium3DTileFeature}.
 *
 * @example
 * const style = new Cesium.VectorStyle({
 *   rules: [
 *     new Cesium.VectorStyleRule({
 *       condition: "${population} > 1000000",
 *       symbolizers: [
 *         new Cesium.CircleSymbolizer({ radius: 10, color: "color('red')" }),
 *       ],
 *     }),
 *     new Cesium.VectorStyleRule({
 *       symbolizers: [
 *         new Cesium.CircleSymbolizer({ radius: 3, color: Cesium.Color.GRAY }),
 *       ],
 *     }),
 *   ],
 * });
 *
 * viewer.scene.primitives.add(style.createPrimitives(collection));
 *
 * @example
 * // Halos are drawn below circles at the same position, whichever rule draws them.
 * const style = new Cesium.VectorStyle({
 *   rules: [
 *     new Cesium.VectorStyleRule({
 *       condition: "${type} === 'school'",
 *       symbologyLayers: [
 *         new Cesium.SymbologyLayer({
 *           name: "halos",
 *           zIndex: -1,
 *           blendOption: Cesium.BlendOption.OPAQUE,
 *           symbolizers: [new Cesium.CircleSymbolizer({ radius: 12 })],
 *         }),
 *         new Cesium.SymbologyLayer({
 *           blendOption: Cesium.BlendOption.OPAQUE,
 *           symbolizers: [
 *             new Cesium.CircleSymbolizer({ radius: 6, color: Cesium.Color.LIME }),
 *           ],
 *         }),
 *       ],
 *     }),
 *     new Cesium.VectorStyleRule({
 *       symbologyLayers: [
 *         new Cesium.SymbologyLayer({
 *           name: "halos",
 *           zIndex: -1,
 *           blendOption: Cesium.BlendOption.OPAQUE,
 *           symbolizers: [new Cesium.CircleSymbolizer({ radius: 10 })],
 *         }),
 *         new Cesium.SymbologyLayer({
 *           blendOption: Cesium.BlendOption.OPAQUE,
 *           symbolizers: [new Cesium.CircleSymbolizer({ radius: 4 })],
 *         }),
 *       ],
 *     }),
 *   ],
 * });
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see VectorStyleRule
 * @see SymbologyLayer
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
   * The rules of the style, in matching order.
   *
   * @type {VectorStyleRule[]}
   * @readonly
   */
  get rules() {
    return this._rules;
  }

  /**
   * Creates the vector primitives that draw a collection with this style. The
   * returned group holds one nested group per drawing level, in drawing order.
   * The {@link SymbologyLayer} instances of different rules that share a name,
   * zIndex, and blending mode form one level, named after them. A level holds
   * one vector primitive per symbolizer type and position, shared by its
   * rules, so the number of primitives does not grow with the number of
   * rules. The group is not added to the scene.
   *
   * @param {BufferPrimitiveCollection<BufferPrimitive>} collection The primitives to draw.
   * @returns {VectorPrimitiveGroup} The created vector primitives.
   */
  createPrimitives(collection) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("collection", collection);
    //>>includeEnd('debug');

    const rules = [...this._rules];
    /** @type {Array<{symbologyLayer: SymbologyLayer, ruleIndex: number}>} */
    const entries = [];
    for (let i = 0; i < rules.length; i++) {
      const symbologyLayers = rules[i].symbologyLayers;
      for (let j = 0; j < symbologyLayers.length; j++) {
        entries.push({ symbologyLayer: symbologyLayers.get(j), ruleIndex: i });
      }
    }
    // Array.prototype.sort is stable, so equal zIndex keeps declaration order.
    entries.sort((a, b) => a.symbologyLayer.zIndex - b.symbologyLayer.zIndex);

    // A level holds at most one layer per rule, so a rule's layers keep their order.
    /** @type {Array<{template: SymbologyLayer, layersByRule: Map<number, SymbologyLayer>}>} */
    const levels = [];
    for (const { symbologyLayer, ruleIndex } of entries) {
      const minimumLevelIndex = levels.reduce(
        (minimum, candidate, index) =>
          candidate.layersByRule.has(ruleIndex) ? index + 1 : minimum,
        0,
      );
      let level = levels.find(
        ({ template, layersByRule }, index) =>
          index >= minimumLevelIndex &&
          !layersByRule.has(ruleIndex) &&
          template.zIndex === symbologyLayer.zIndex &&
          template.name === symbologyLayer.name &&
          template.blendOption === symbologyLayer.blendOption,
      );
      if (!defined(level)) {
        level = { template: symbologyLayer, layersByRule: new Map() };
        levels.push(level);
      }
      level.layersByRule.set(ruleIndex, symbologyLayer);
    }

    // Every primitive of the style shares one match per feature, cleared once per frame.
    const ruleMatches = { frameNumber: -1, matches: new Map() };
    const matchRule = (/** @type {*} */ feature) => {
      let ruleIndex = ruleMatches.matches.get(feature);
      if (ruleIndex === undefined) {
        ruleIndex = rules.findIndex((rule) => rule._matches(feature));
        ruleMatches.matches.set(feature, ruleIndex);
      }
      return ruleIndex;
    };
    const levelGroups = levels.map(
      ({ template, layersByRule }) =>
        new VectorPrimitiveGroup({
          name: template.name,
          primitives: createLevelPrimitives(
            collection,
            layersByRule,
            template.blendOption,
            template.zIndex,
            matchRule,
            rules[0]?.condition === true,
          ),
        }),
    );
    const group = new VectorPrimitiveGroup({ primitives: levelGroups });
    for (const primitive of group.flatten()) {
      primitive._ruleMatches = ruleMatches;
    }
    return group;
  }

  /**
   * Draws the features of a {@link FeatureLayer} with this style. Features
   * loaded in tiles, as in a {@link Cesium3DTileset} or an
   * {@link MVTDataProvider}, are drawn as their tiles are selected, while the
   * group is updated as part of {@link Scene#primitives}; otherwise they keep
   * their default appearance. The style
   * is applied when each collection is first drawn; later changes to the
   * style are not applied.
   * <p>
   * Collections that no symbolizer applies to keep their default appearance.
   * This is temporary while only point symbolizers exist; a compiled layer
   * will eventually be drawn only by its style.
   * </p>
   *
   * @param {FeatureLayer} featureLayer The layer to draw.
   * @returns {VectorPrimitiveGroup} The group to add to {@link Scene#primitives}. Destroying it restores the default appearance. For a tiled layer the group has no members, since tile contents hold the styled primitives.
   *
   * @example
   * const layer = tileset.featureLayers.getByName("Roads")[0];
   * const vectors = viewer.scene.primitives.add(style.compile(layer));
   * vectors.show = false;
   */
  compile(featureLayer) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("featureLayer", featureLayer);
    //>>includeEnd('debug');

    const createCollections = featureLayer._createCollections;
    const collections = defined(createCollections) ? createCollections() : [];
    const primitives = collections.map((collection) =>
      this.createPrimitives(collection),
    );
    const group = new VectorPrimitiveGroup({
      name: featureLayer.name,
      primitives,
    });
    group._style = this;
    group._featureLayer = featureLayer;
    group._collections = collections;
    group._unstyledCollections = collections.filter(
      (_, i) => primitives[i].flatten().length === 0,
    );
    if (!defined(createCollections)) {
      featureLayer._vectorPrimitiveGroups.add(group);
    }
    return group;
  }
}

/**
 * Creates one vector primitive per symbolizer type and position in a level's layers.
 *
 * @param {BufferPrimitiveCollection<BufferPrimitive>} collection
 * @param {Map<number, SymbologyLayer>} layersByRule
 * @param {BlendOption} blendOption
 * @param {number} zIndex
 * @param {function(*): number} matchRule
 * @param {boolean} firstRuleMatchesAll
 * @returns {VectorPrimitive[]}
 * @ignore
 */
function createLevelPrimitives(
  collection,
  layersByRule,
  blendOption,
  zIndex,
  matchRule,
  firstRuleMatchesAll,
) {
  /** @type {Array<{symbolizer: CircleSymbolizer, position: number, symbolizersByRule: Map<number, CircleSymbolizer>}>} */
  const batches = [];
  for (const [ruleIndex, symbologyLayer] of layersByRule) {
    const symbolizers = symbologyLayer.symbolizers;
    for (let k = 0; k < symbolizers.length; k++) {
      const symbolizer = symbolizers[k];
      let batch = batches.find(
        (b) =>
          b.symbolizer.constructor === symbolizer.constructor &&
          b.position === k,
      );
      if (!defined(batch)) {
        batch = { symbolizer, position: k, symbolizersByRule: new Map() };
        batches.push(batch);
      }
      batch.symbolizersByRule.set(ruleIndex, symbolizer);
    }
  }
  batches.sort((a, b) => a.position - b.position);

  const primitives = [];
  for (const { symbolizer, symbolizersByRule } of batches) {
    const primitive = symbolizer._createPrimitive(
      collection,
      symbolizersByRule,
      matchRule,
      firstRuleMatchesAll && symbolizersByRule.has(0),
      blendOption,
    );
    if (defined(primitive)) {
      primitive.zIndex = zIndex;
      primitives.push(primitive);
    }
  }
  return primitives;
}

export default VectorStyle;
