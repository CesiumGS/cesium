// @ts-check

import { DeveloperError } from "@cesium/core";
/** @import { Components } from "../ModelComponents.js"; */
/** @import GltfJsonLoader from "../GltfJsonLoader.js"; */

/**
 * Produces the component tree of a model, which {@link ModelGpuResources}
 * creates GPU resources from. A model source fetches and parses its content
 * and loads the data the tree needs in <code>load()</code>, without a frame
 * state. Bulk data stays in the data loaders the tree refers to.
 *
 * @interface
 *
 * @see GltfSource
 * @see PntsSource
 * @see GeoJsonSource
 * @see B3dmLoader
 * @see I3dmLoader
 *
 * @private
 */
class ModelSource {
  constructor() {
    DeveloperError.throwInstantiationError();
  }

  /**
   * The component tree, once <code>load()</code> resolves.
   *
   * @type {Components}
   * @readonly
   */
  get components() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Whether textures may continue to load after the model is ready.
   *
   * @type {boolean}
   * @readonly
   */
  get incrementallyLoadTextures() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * The loader of the glTF JSON, when its cache entry is kept for later loads
   * of the same glTF; otherwise, <code>undefined</code>.
   *
   * @type {GltfJsonLoader|undefined}
   * @readonly
   */
  get gltfJsonLoader() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Fetches and parses the content, and loads the data the component tree
   * needs.
   *
   * @returns {Promise<ModelSource|undefined>} A promise that resolves to this model source once the component tree is complete, or to <code>undefined</code> if it was unloaded while loading.
   */
  load() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Returns whether this model source has been unloaded.
   *
   * @returns {boolean} <code>true</code> if this model source has been unloaded; otherwise, <code>false</code>.
   */
  isUnloaded() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Releases this model source's references to the loaders holding its data,
   * and clears the values the component tree holds in memory, such as
   * <code>typedArray</code>. The component tree and the data loaders stay
   * alive while other objects, such as {@link ModelGpuResources}, reference
   * them.
   */
  unload() {
    DeveloperError.throwInstantiationError();
  }
}

export default ModelSource;
