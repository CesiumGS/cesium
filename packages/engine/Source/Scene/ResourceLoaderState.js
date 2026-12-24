// @ts-check

/**
 * The {@link ResourceLoader} state.
 *
 * @enum {number}
 * @private
 */
const ResourceLoaderState = {
  /**
   * The resource has not yet been loaded.
   *
   * @type {number}
   * @constant
   * @private
   */
  UNLOADED: 0,
  /**
   * The resource is loading. In this state, external resources are fetched as needed.
   *
   * @type {number}
   * @constant
   * @private
   */
  LOADING: 1,
  /**
   * The resource has finished loading; the results are ready to be used.
   *
   * @type {number}
   * @constant
   * @private
   */
  READY: 2,
  /**
   * The resource loading has failed due to an error.
   *
   * @type {number}
   * @constant
   * @private
   */
  FAILED: 3,
};

Object.freeze(ResourceLoaderState);

export default ResourceLoaderState;
