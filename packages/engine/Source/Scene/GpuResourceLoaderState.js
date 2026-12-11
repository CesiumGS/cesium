// @ts-check

/**
 * The {@link GpuResourceLoader} state.
 * @enum {number}
 * @private
 */
const GpuResourceLoaderState = {
  /**
   * The loader is waiting for the data it uploads to load.
   *
   * @type {number}
   * @constant
   * @private
   */
  WAITING_FOR_DATA: 0,
  /**
   * The data is being transcoded to a format the context supports.
   *
   * @type {number}
   * @constant
   * @private
   */
  TRANSCODING: 1,
  /**
   * The data is ready, and the GPU resource is being created.
   *
   * @type {number}
   * @constant
   * @private
   */
  UPLOADING: 2,
  /**
   * The GPU resource is ready to be used.
   *
   * @type {number}
   * @constant
   * @private
   */
  READY: 3,
  /**
   * Loading the data or creating the GPU resource has failed.
   *
   * @type {number}
   * @constant
   * @private
   */
  FAILED: 4,
};

Object.freeze(GpuResourceLoaderState);

export default GpuResourceLoaderState;
