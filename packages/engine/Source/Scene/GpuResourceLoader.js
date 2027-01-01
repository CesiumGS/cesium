// @ts-check

import { DeveloperError, destroyObject } from "@cesium/core";
import getLoaderError from "./getLoaderError.js";

/** @import { RuntimeError } from "@cesium/core"; */
/** @import FrameState from "./FrameState.js"; */

/**
 * A cached GPU resource, created from a data holder that a {@link ResourceLoader} loads.
 * <p>
 * A subclass takes its own {@link ResourceCache} reference to the data holder it uploads,
 * and starts the holder's <code>load()</code> when constructed. <code>process</code> creates
 * the GPU object once the holder is loaded, returns <code>true</code> once it's ready, and then
 * releases the holder.
 * </p>
 * <p>
 * This type describes an interface and is not intended to be instantiated directly.
 * </p>
 *
 * @abstract
 * @see ResourceCache
 * @private
 */
class GpuResourceLoader {
  /**
   * The cache key of the resource. It includes the id of the context the resource is created for.
   *
   * @type {string}
   * @readonly
   * @ignore
   */
  get cacheKey() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Processes the resource until it becomes ready.
   *
   * @param {FrameState} frameState The frame state.
   * @returns {boolean} <code>true</code> once the resource is ready.
   * @ignore
   */
  process(frameState) {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Unloads the resource.
   * @ignore
   */
  unload() {}

  /**
   * Constructs a {@link RuntimeError} from an errorMessage and an error.
   *
   * @param {string} errorMessage The error message.
   * @param {Error} [error] The error.
   *
   * @returns {RuntimeError} The runtime error.
   * @ignore
   */
  getError(errorMessage, error) {
    return getLoaderError(errorMessage, error);
  }

  /**
   * Returns true if this object was destroyed; otherwise, false.
   * <br /><br />
   * If this object was destroyed, it should not be used; calling any function other than
   * <code>isDestroyed</code> will result in a {@link DeveloperError} exception.
   *
   * @returns {boolean} <code>true</code> if this object was destroyed; otherwise, <code>false</code>.
   *
   * @see GpuResourceLoader#destroy
   * @ignore
   */
  isDestroyed() {
    return false;
  }

  /**
   * Destroys the loaded resource.
   * <br /><br />
   * Once an object is destroyed, it should not be used; calling any function other than
   * <code>isDestroyed</code> will result in a {@link DeveloperError} exception.  Therefore,
   * assign the return value (<code>undefined</code>) to the object as done in the example.
   *
   * @exception {DeveloperError} This object was destroyed, i.e., destroy() was called.
   *
   * @example
   * gpuResourceLoader = gpuResourceLoader && gpuResourceLoader.destroy();
   *
   * @see GpuResourceLoader#isDestroyed
   * @ignore
   */
  destroy() {
    this.unload();
    return destroyObject(this);
  }
}

export default GpuResourceLoader;
