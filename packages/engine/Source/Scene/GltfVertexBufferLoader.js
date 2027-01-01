// @ts-check

import { Check, Frozen, defined } from "@cesium/core";
import Buffer from "../Renderer/Buffer.js";
import BufferUsage from "../Renderer/BufferUsage.js";
import GpuResourceLoader from "./GpuResourceLoader.js";
import GpuResourceLoaderState from "./GpuResourceLoaderState.js";
import JobType from "./JobType.js";

/** @import { RuntimeError, TypedArray } from "@cesium/core"; */
/** @import Context from "../Renderer/Context.js"; */
/** @import FrameState from "./FrameState.js"; */
/** @import GltfVertexDataLoader from "./GltfVertexDataLoader.js"; */
/** @import { Quantization } from "./ModelComponents.js"; */
/** @import ResourceCache from "./ResourceCache.js"; */

/**
 * Creates a vertex buffer from the values that a {@link GltfVertexDataLoader} holds.
 * <p>
 * Implements the {@link GpuResourceLoader} interface.
 * </p>
 *
 * @private
 */
class GltfVertexBufferLoader extends GpuResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {ResourceCache} options.resourceCache The {@link ResourceCache} (to avoid circular dependencies).
   * @param {GltfVertexDataLoader} options.vertexDataLoader The cached loader holding the vertex attribute values.
   * @param {string} [options.cacheKey] The cache key of the resource.
   * @param {boolean} [options.asynchronous=true] Determines if WebGL resource creation will be spread out over several frames or block until all WebGL resources are created.
   */
  constructor(options) {
    super();

    options = options ?? Frozen.EMPTY_OBJECT;
    const {
      resourceCache,
      vertexDataLoader,
      cacheKey,
      asynchronous = true,
    } = options;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.func("options.resourceCache", resourceCache);
    Check.typeOf.object("options.vertexDataLoader", vertexDataLoader);
    //>>includeEnd('debug');

    this._resourceCache = resourceCache;
    this._vertexDataLoader = /** @type {GltfVertexDataLoader} */ (
      resourceCache.get(vertexDataLoader.cacheKey)
    );
    this._cacheKey = cacheKey;
    this._asynchronous = asynchronous;
    /** @type {Buffer} */
    this._buffer = undefined;
    /** @type {Quantization} */
    this._quantization = undefined;
    this._state = GpuResourceLoaderState.WAITING_FOR_DATA;
    /** @type {Error} */
    this._error = undefined;

    loadVertexData(this);
  }

  /**
   * The cache key of the resource.
   *
   * @type {string}
   * @readonly
   * @ignore
   */
  get cacheKey() {
    return this._cacheKey;
  }

  /**
   * The vertex buffer.
   *
   * @type {Buffer}
   * @readonly
   * @ignore
   */
  get buffer() {
    return this._buffer;
  }

  /**
   * Information about the quantized vertex attribute after Draco decode.
   *
   * @type {Quantization}
   * @readonly
   * @ignore
   */
  get quantization() {
    return this._quantization;
  }

  /**
   * Creates the vertex buffer once the vertex attribute values are loaded.
   *
   * @param {FrameState} frameState The frame state.
   * @returns {boolean} <code>true</code> once the vertex buffer is ready.
   *
   * @exception {RuntimeError} Failed to load vertex buffer.
   * @ignore
   */
  process(frameState) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("frameState", frameState);
    //>>includeEnd('debug');

    if (this._state === GpuResourceLoaderState.READY) {
      return true;
    }

    if (this._state === GpuResourceLoaderState.FAILED) {
      throw this.getError("Failed to load vertex buffer", this._error);
    }

    if (this._state !== GpuResourceLoaderState.UPLOADING) {
      return false;
    }

    const vertexDataLoader = this._vertexDataLoader;
    let buffer;
    const typedArray = vertexDataLoader.typedArray;
    if (this._asynchronous) {
      const vertexBufferJob = scratchVertexBufferJob;
      vertexBufferJob.set(typedArray, frameState.context);
      const jobScheduler = frameState.jobScheduler;
      if (!jobScheduler.execute(vertexBufferJob, JobType.BUFFER)) {
        // Job scheduler is full. Try again next frame.
        return false;
      }
      buffer = vertexBufferJob.buffer;
    } else {
      buffer = createVertexBuffer(typedArray, frameState.context);
    }

    this._buffer = buffer;
    this._quantization = vertexDataLoader.quantization;
    this._resourceCache.unload(vertexDataLoader);
    this._vertexDataLoader = undefined;
    this._state = GpuResourceLoaderState.READY;
    this._resourceCache.statistics.addGeometryLoader(this);
    return true;
  }

  /**
   * Unloads the resource.
   * @ignore
   */
  unload() {
    if (defined(this._buffer)) {
      this._buffer.destroy();
    }

    if (defined(this._vertexDataLoader)) {
      this._resourceCache.unload(this._vertexDataLoader);
    }

    this._vertexDataLoader = undefined;
    this._buffer = undefined;
  }
}

/**
 * @param {GltfVertexBufferLoader} vertexBufferLoader The loader.
 * @private
 */
async function loadVertexData(vertexBufferLoader) {
  try {
    await vertexBufferLoader._vertexDataLoader.load();
    if (vertexBufferLoader.isDestroyed()) {
      return;
    }

    vertexBufferLoader._state = GpuResourceLoaderState.UPLOADING;
  } catch (error) {
    if (vertexBufferLoader.isDestroyed()) {
      return;
    }

    vertexBufferLoader._error = error;
    vertexBufferLoader._state = GpuResourceLoaderState.FAILED;
  }
}

class CreateVertexBufferJob {
  constructor() {
    this.typedArray = undefined;
    this.context = undefined;
    this.buffer = undefined;
  }

  /**
   * @param {TypedArray} typedArray The vertex attribute values.
   * @param {Context} context The context to create the buffer in.
   * @ignore
   */
  set(typedArray, context) {
    this.typedArray = typedArray;
    this.context = context;
  }

  execute() {
    this.buffer = createVertexBuffer(this.typedArray, this.context);
  }
}

/**
 * @param {TypedArray} typedArray The vertex attribute values.
 * @param {Context} context The context to create the buffer in.
 * @returns {Buffer} The vertex buffer.
 * @private
 */
function createVertexBuffer(typedArray, context) {
  const buffer = Buffer.createVertexBuffer({
    typedArray: typedArray,
    context: context,
    usage: BufferUsage.STATIC_DRAW,
  });
  buffer.vertexArrayDestroyable = false;
  return buffer;
}

const scratchVertexBufferJob = new CreateVertexBufferJob();

export default GltfVertexBufferLoader;
