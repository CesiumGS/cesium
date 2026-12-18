import { Check, Frozen, defined } from "@cesium/core";
import Buffer from "../Renderer/Buffer.js";
import BufferUsage from "../Renderer/BufferUsage.js";
import GpuResourceLoader from "./GpuResourceLoader.js";
import GpuResourceLoaderState from "./GpuResourceLoaderState.js";
import JobType from "./JobType.js";

/**
 * Creates an index buffer from the indices that a {@link GltfIndexDataLoader} holds.
 * <p>
 * Implements the {@link GpuResourceLoader} interface.
 * </p>
 *
 * @private
 */
class GltfIndexBufferLoader extends GpuResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {ResourceCache} options.resourceCache The {@link ResourceCache} (to avoid circular dependencies).
   * @param {GltfIndexDataLoader} options.indexDataLoader The cached loader holding the indices.
   * @param {string} [options.cacheKey] The cache key of the resource.
   * @param {boolean} [options.asynchronous=true] Determines if WebGL resource creation will be spread out over several frames or block until all WebGL resources are created.
   */
  constructor(options) {
    super();

    options = options ?? Frozen.EMPTY_OBJECT;
    const {
      resourceCache,
      indexDataLoader,
      cacheKey,
      asynchronous = true,
    } = options;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.func("options.resourceCache", resourceCache);
    Check.typeOf.object("options.indexDataLoader", indexDataLoader);
    //>>includeEnd('debug');

    this._resourceCache = resourceCache;
    this._indexDataLoader = resourceCache.get(indexDataLoader.cacheKey);
    this._cacheKey = cacheKey;
    this._asynchronous = asynchronous;
    this._buffer = undefined;
    this._indexDatatype = undefined;
    this._state = GpuResourceLoaderState.WAITING_FOR_DATA;
    this._error = undefined;

    loadIndexData(this);
  }

  /**
   * The cache key of the resource.
   *
   * @type {string}
   * @readonly
   * @private
   */
  get cacheKey() {
    return this._cacheKey;
  }

  /**
   * The index buffer.
   *
   * @type {Buffer}
   * @readonly
   * @private
   */
  get buffer() {
    return this._buffer;
  }

  /**
   * The index datatype after decode.
   *
   * @type {IndexDatatype}
   * @readonly
   * @private
   */
  get indexDatatype() {
    return this._indexDatatype;
  }

  /**
   * Creates the index buffer once the indices are loaded.
   *
   * @param {FrameState} frameState The frame state.
   * @returns {boolean} <code>true</code> once the index buffer is ready.
   *
   * @exception {RuntimeError} Failed to load index buffer.
   * @private
   */
  process(frameState) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("frameState", frameState);
    //>>includeEnd('debug');

    if (this._state === GpuResourceLoaderState.READY) {
      return true;
    }

    if (this._state === GpuResourceLoaderState.FAILED) {
      throw this.getError("Failed to load index buffer", this._error);
    }

    if (this._state !== GpuResourceLoaderState.UPLOADING) {
      return false;
    }

    const indexDataLoader = this._indexDataLoader;
    const typedArray = indexDataLoader.typedArray;
    const indexDatatype = indexDataLoader.indexDatatype;
    let buffer;
    if (this._asynchronous) {
      const indexBufferJob = scratchIndexBufferJob;
      indexBufferJob.set(typedArray, indexDatatype, frameState.context);
      const jobScheduler = frameState.jobScheduler;
      if (!jobScheduler.execute(indexBufferJob, JobType.BUFFER)) {
        // Job scheduler is full. Try again next frame.
        return false;
      }
      buffer = indexBufferJob.buffer;
    } else {
      buffer = createIndexBuffer(typedArray, indexDatatype, frameState.context);
    }

    this._buffer = buffer;
    this._indexDatatype = indexDatatype;
    this._resourceCache.unload(indexDataLoader);
    this._indexDataLoader = undefined;
    this._state = GpuResourceLoaderState.READY;
    this._resourceCache.statistics.addGeometryLoader(this);
    return true;
  }

  /**
   * Unloads the resource.
   * @private
   */
  unload() {
    if (defined(this._buffer)) {
      this._buffer.destroy();
    }

    if (defined(this._indexDataLoader)) {
      this._resourceCache.unload(this._indexDataLoader);
    }

    this._indexDataLoader = undefined;
    this._buffer = undefined;
  }
}

async function loadIndexData(indexBufferLoader) {
  try {
    await indexBufferLoader._indexDataLoader.load();
    if (indexBufferLoader.isDestroyed()) {
      return;
    }

    indexBufferLoader._state = GpuResourceLoaderState.UPLOADING;
  } catch (error) {
    if (indexBufferLoader.isDestroyed()) {
      return;
    }

    indexBufferLoader._error = error;
    indexBufferLoader._state = GpuResourceLoaderState.FAILED;
  }
}

class CreateIndexBufferJob {
  constructor() {
    this.typedArray = undefined;
    this.indexDatatype = undefined;
    this.context = undefined;
    this.buffer = undefined;
  }

  set(typedArray, indexDatatype, context) {
    this.typedArray = typedArray;
    this.indexDatatype = indexDatatype;
    this.context = context;
  }

  execute() {
    this.buffer = createIndexBuffer(
      this.typedArray,
      this.indexDatatype,
      this.context,
    );
  }
}

function createIndexBuffer(typedArray, indexDatatype, context) {
  const buffer = Buffer.createIndexBuffer({
    typedArray: typedArray,
    context: context,
    usage: BufferUsage.STATIC_DRAW,
    indexDatatype: indexDatatype,
  });
  buffer.vertexArrayDestroyable = false;
  return buffer;
}

const scratchIndexBufferJob = new CreateIndexBufferJob();

export default GltfIndexBufferLoader;
