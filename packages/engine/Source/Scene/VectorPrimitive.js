// @ts-check

import {
  Cartesian2,
  Check,
  DeveloperError,
  defined,
  destroyObject,
} from "@cesium/core";
import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js";

/** @import FrameState from "./FrameState.js"; */
/** @import BufferPrimitive from "./BufferPrimitive.js"; */

/**
 * @typedef {object} VectorPrimitiveOptions
 * @property {BufferPrimitiveCollection<BufferPrimitive>} collection The primitives drawn by the vector primitive.
 * @property {boolean} [show=true] Whether the vector primitive is drawn.
 * @property {number} [zIndex=0] Offsets the depth of the vector primitive, so that it is drawn above coincident or nearly coincident geometry with a lower zIndex. Translucent vector primitives blend independently of zIndex.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * Draws the primitives of a {@link BufferPrimitiveCollection} with a style
 * held by the vector primitive. Several vector primitives may draw the same
 * collection. Vector primitives are drawn when added to
 * {@link Scene#primitives}.
 *
 * @abstract
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see CircleVectorPrimitive
 */
class VectorPrimitive {
  /**
   * @param {VectorPrimitiveOptions} options
   */
  constructor(options) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options", options);
    Check.typeOf.object("options.collection", options.collection);
    //>>includeEnd('debug');

    /**
     * @type {BufferPrimitiveCollection<BufferPrimitive>}
     * @protected
     * @ignore
     */
    this._collection = options.collection;

    /**
     * Whether the vector primitive is drawn.
     * @type {boolean}
     * @default true
     */
    this.show = options.show ?? true;

    /**
     * Offsets the depth of the vector primitive, so that it is drawn above
     * coincident or nearly coincident geometry with a lower zIndex. The offset
     * applies only with a logarithmic depth buffer and does not separate
     * geometry at clearly different depths. Translucent vector primitives
     * blend independently of zIndex.
     * @type {number}
     * @default 0
     */
    this.zIndex = options.zIndex ?? 0;

    /**
     * @type {{destroy: Function}|undefined}
     * @protected
     * @ignore
     */
    this._renderContext = undefined;

    /**
     * Visual properties, each a value or a per-primitive callback.
     * @type {Record<string, *>}
     * @protected
     * @ignore
     */
    this._style = {};

    /**
     * @type {boolean}
     * @ignore
     */
    this._hasStyleCallbacks = false;

    /**
     * Incremented whenever a visual property changes; renderers compare it to
     * decide when to re-evaluate per-primitive callbacks.
     * @type {number}
     * @ignore
     */
    this._styleVersion = 0;

    /**
     * The rule index each feature matches, shared by the primitives of a style
     * and cleared once per frame and when a style is marked dirty.
     * @type {{frameNumber: number, matches: Map<*, number>}|undefined}
     * @ignore
     */
    this._ruleMatches = undefined;
  }

  /**
   * The primitives drawn by the vector primitive. The vector primitive does not
   * own the collection; destroying it leaves the collection intact.
   *
   * @type {BufferPrimitiveCollection<BufferPrimitive>}
   * @readonly
   */
  get collection() {
    return this._collection;
  }

  /**
   * Marks the visual properties as dirty, so per-primitive callbacks are
   * evaluated again on the next frame. Callbacks are otherwise evaluated only
   * when a primitive changes or a property is assigned, so call this after
   * changing data that a callback reads.
   */
  makeStyleDirty() {
    this._ruleMatches?.matches.clear();
    this._styleVersion++;
  }

  /**
   * @param {string} name
   * @returns {*}
   * @protected
   * @ignore
   */
  _getStyle(name) {
    return this._style[name];
  }

  /**
   * @param {string} name
   * @param {*} value
   * @protected
   * @ignore
   */
  _setStyle(name, value) {
    this._style[name] = value;
    this._hasStyleCallbacks = Object.values(this._style).some(
      (styleValue) => typeof styleValue === "function",
    );
    this._styleVersion++;
  }

  /**
   * Returns the value of a visual property for a primitive, calling it if it
   * is a callback.
   *
   * @param {*} value
   * @param {BufferPrimitive} primitive
   * @returns {*}
   * @protected
   * @ignore
   */
  static _evaluate(value, primitive) {
    return typeof value === "function" ? value(primitive) : value;
  }

  /**
   * Offsets the logarithmic depth written by a fragment shader toward the
   * camera by the zIndex of a vector primitive.
   *
   * @param {{zIndex: number}} style
   * @param {string[]} fragmentDefines
   * @param {Record<string, function(): *>} uniformMap
   * @ignore
   */
  static _addDepthOffset(style, fragmentDefines, uniformMap) {
    const depthOffset = new Cartesian2();
    fragmentDefines.push("POLYGON_OFFSET");
    uniformMap.u_polygonOffset = () =>
      Cartesian2.fromElements(-style.zIndex, -style.zIndex, depthOffset);
  }

  /**
   * @param {FrameState} frameState
   * @ignore
   */
  update(frameState) {
    const passes = frameState.passes;
    if (!this.show || !(passes.render || passes.pick)) {
      return;
    }

    const ruleMatches = this._ruleMatches;
    if (
      defined(ruleMatches) &&
      ruleMatches.frameNumber !== frameState.frameNumber
    ) {
      ruleMatches.matches.clear();
      ruleMatches.frameNumber = frameState.frameNumber;
    }

    // Updates bounds and pick ids without drawing the collection itself.
    BufferPrimitiveCollection.prototype.update.call(
      this._collection,
      frameState,
    );

    this._renderContext = this._render(frameState, this._renderContext);
  }

  /**
   * Draws the collection, returning the render context to pass on the next call.
   *
   * @param {FrameState} frameState
   * @param {*} renderContext
   * @returns {*}
   * @protected
   * @abstract
   * @ignore
   */
  _render(frameState, renderContext) {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Returns true if this object was destroyed; otherwise, false.
   *
   * @returns {boolean} True if this object was destroyed; otherwise, false.
   */
  isDestroyed() {
    return false;
  }

  /**
   * Destroys the GPU resources of the vector primitive. The collection is not
   * destroyed.
   */
  destroy() {
    this._renderContext?.destroy();
    this._renderContext = undefined;
    return destroyObject(this);
  }
}

export default VectorPrimitive;
