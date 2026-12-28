// @ts-check

import { Check, Frozen, destroyObject } from "@cesium/core";

/** @import { Components } from "../ModelComponents.js"; */

/**
 * The GPU resources of a model, and the component tree that describes them.
 *
 * @private
 */
class ModelGpuResources {
  /**
   * @param {object} options Object with the following properties:
   * @param {{components: Components}} options.modelSource The loader that produced the component tree.
   */
  constructor(options) {
    options = options ?? Frozen.EMPTY_OBJECT;
    const { modelSource } = options;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options.modelSource", modelSource);
    //>>includeEnd('debug');

    /** @type {Components} */
    this._components = modelSource.components;
  }

  /**
   * The component tree describing the model.
   *
   * @type {Components}
   * @readonly
   * @ignore
   */
  get components() {
    return this._components;
  }

  /**
   * Returns true if this object was destroyed; otherwise, false.
   *
   * @returns {boolean} <code>true</code> if this object was destroyed; otherwise, <code>false</code>.
   * @ignore
   */
  isDestroyed() {
    return false;
  }

  /**
   * Destroys the GPU resources.
   *
   * @ignore
   */
  destroy() {
    return destroyObject(this);
  }
}

export default ModelGpuResources;
