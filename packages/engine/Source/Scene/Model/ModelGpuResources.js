// @ts-check

import { Check, Frozen, defined, destroyObject } from "@cesium/core";
import Buffer from "../../Renderer/Buffer.js";
import BufferUsage from "../../Renderer/BufferUsage.js";
import InstanceAttributeSemantic from "../InstanceAttributeSemantic.js";
import ResourceCache from "../ResourceCache.js";
import VertexAttributeSemantic from "../VertexAttributeSemantic.js";

/** @import { IndexDatatype, TypedArray } from "@cesium/core"; */
/** @import ClassificationType from "../ClassificationType.js"; */
/** @import FrameState from "../FrameState.js"; */
/** @import GltfIndexDataLoader from "../GltfIndexDataLoader.js"; */
/** @import GltfVertexDataLoader from "../GltfVertexDataLoader.js"; */
/** @import Texture from "../../Renderer/Texture.js"; */
/** @import { Attribute, Components, Indices, Instances, Primitive, Quantization, TextureReader } from "../ModelComponents.js"; */
/** @import PropertyTable from "../PropertyTable.js"; */

/**
 * The loader that produced a component tree. Until it creates no GPU
 * resources itself, its <code>process</code> is called until it's ready.
 *
 * @typedef {object} ModelSource
 * @property {Components} components The component tree.
 * @property {boolean} [incrementallyLoadTextures] Whether textures may load after the model is ready.
 * @property {boolean} [texturesLoaded] Whether the textures are loaded.
 * @property {function(FrameState): boolean} process Processes the loader, returning whether it's ready.
 * @property {function(): void} destroy Destroys the loader.
 * @private
 */

/**
 * Whether an attribute or indices need a GPU buffer, retained values, or both.
 *
 * @typedef {object} GpuResourceUsage
 * @property {boolean} loadBuffer Whether a GPU buffer is needed.
 * @property {boolean} loadTypedArray Whether tightly packed values are retained in memory.
 * @private
 */

/**
 * Where an attribute's values start in its vertex buffer or retained typed
 * array, and the number of bytes between the start of one element and the next.
 *
 * @typedef {object} VertexLayout
 * @property {number} byteOffset The offset of the first value.
 * @property {number|undefined} byteStride The stride, or <code>undefined</code> if the values are tightly packed.
 * @private
 */

/**
 * The layout of tightly packed values.
 *
 * @type {VertexLayout}
 * @private
 */
const packedLayout = Object.freeze({ byteOffset: 0, byteStride: undefined });

/**
 * The GPU resources of a model, and the CPU data retained for rendering it.
 * The model, its scene graph, and its pipeline stages read buffers, textures,
 * and retained typed arrays through lookups keyed by the description objects
 * of the component tree.
 *
 * @private
 */
class ModelGpuResources {
  /**
   * @param {object} options Object with the following properties:
   * @param {ModelSource} options.modelSource The loader that produced the component tree, once its <code>load()</code> resolves.
   * @param {boolean} [options.asynchronous=true] Determines if WebGL resource creation will be spread out over several frames or block until all WebGL resources are created.
   * @param {boolean} [options.enablePick=false] Whether to retain the values needed for picking without WebGL 2.
   * @param {boolean} [options.projectTo2D=false] Whether to retain the values needed for projecting the model to 2D.
   * @param {boolean} [options.enableDebugWireframe=false] Whether to retain the indices needed for wireframes without WebGL 2.
   * @param {ClassificationType} [options.classificationType] The classification type, when the model classifies other geometry.
   */
  constructor(options) {
    options = options ?? Frozen.EMPTY_OBJECT;
    const {
      modelSource,
      asynchronous = true,
      enablePick = false,
      projectTo2D = false,
      enableDebugWireframe = false,
      classificationType,
    } = options;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options.modelSource", modelSource);
    //>>includeEnd('debug');

    this._modelSource = modelSource;
    /** @type {Components} */
    this._components = modelSource.components;
    this._asynchronous = asynchronous;
    this._enablePick = enablePick;
    this._projectTo2D = projectTo2D;
    this._enableDebugWireframe = enableDebugWireframe;
    this._loadForClassification = defined(classificationType);

    /**
     * The data loaders this object holds a reference to, with the number of
     * uses that aren't finished yet.
     *
     * @type {Map<GltfVertexDataLoader|GltfIndexDataLoader, number>}
     */
    this._dataLoaders = new Map();
    acquireDataLoaders(this);

    /** @type {Map<Attribute, Buffer>} */
    this._vertexBuffers = new Map();
    /** @type {Map<Indices, Buffer>} */
    this._indexBuffers = new Map();
    /** @type {Map<Attribute|Indices, TypedArray>} */
    this._typedArrays = new Map();

    // Values that describe the loaded data, which the component tree can't
    // describe before the data is decoded or packed
    /** @type {Map<Attribute, Quantization>} */
    this._quantizations = new Map();
    /** @type {Map<Indices, IndexDatatype>} */
    this._indexDatatypes = new Map();
    /** @type {Map<Attribute, VertexLayout>} */
    this._vertexLayouts = new Map();

    // Buffers created from values held in memory. Attributes or indices that
    // share a typed array share its buffer, and the weak maps don't keep the
    // typed arrays in memory after their buffers are created.
    /** @type {WeakMap<TypedArray, Buffer>} */
    this._createdVertexBuffers = new WeakMap();
    /** @type {WeakMap<TypedArray, Buffer>} */
    this._createdIndexBuffers = new WeakMap();
    /** @type {Buffer[]} */
    this._createdBuffers = [];

    /** @type {any[]} */
    this._bufferLoaders = [];
    /** @type {Array<function(): void|undefined>} */
    this._bufferCallbacks = [];
    /** @type {Array<Promise<void>>} */
    this._typedArrayPromises = [];
    this._typedArraysLoaded = false;
    this._error = undefined;
    this._failed = false;

    this._geometryRequested = false;
    this._geometryReady = false;
    this._finished = false;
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
   * Whether textures may continue to load after the model is ready.
   *
   * @type {boolean}
   * @readonly
   * @ignore
   */
  get incrementallyLoadTextures() {
    return this._modelSource.incrementallyLoadTextures ?? false;
  }

  /**
   * Whether the textures are loaded, when they load incrementally.
   *
   * @type {boolean}
   * @readonly
   * @ignore
   */
  get texturesLoaded() {
    return this._modelSource.texturesLoaded ?? false;
  }

  /**
   * Creates the GPU resources and retained values of the model. Called each
   * frame until it returns <code>true</code>, and then while textures load
   * incrementally.
   *
   * @param {FrameState} frameState The frame state.
   * @returns {boolean} <code>true</code> once the resources needed to render the model are ready.
   * @ignore
   */
  process(frameState) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("frameState", frameState);
    //>>includeEnd('debug');

    if (this._finished) {
      return true;
    }

    if (this._failed) {
      return false;
    }

    // Ensures frames continue to render in requestRender mode while resources are processing
    frameState.afterRender.push(() => true);

    if (defined(this._error)) {
      const error = this._error;
      this._error = undefined;
      fail(this);
      throw error;
    }

    if (!this._geometryRequested) {
      this._geometryRequested = true;
      requestGeometry(this, frameState);
    }

    if (!this._geometryReady) {
      try {
        this._geometryReady = processGeometry(this, frameState);
      } catch (error) {
        fail(this);
        throw error;
      }
    }

    const sourceReady = this._modelSource.process(frameState);
    const ready = this._geometryReady && sourceReady;

    this._finished =
      ready && (!this.incrementallyLoadTextures || this.texturesLoaded);
    return ready;
  }

  /**
   * Gets the vertex buffer of an attribute.
   *
   * @param {Attribute} attribute The attribute.
   * @returns {Buffer|undefined} The vertex buffer, or <code>undefined</code> if the attribute has none.
   * @ignore
   */
  getVertexBuffer(attribute) {
    return this._vertexBuffers.get(attribute);
  }

  /**
   * Gets the index buffer of indices.
   *
   * @param {Indices} indices The indices.
   * @returns {Buffer|undefined} The index buffer, or <code>undefined</code> if the indices have none.
   * @ignore
   */
  getIndexBuffer(indices) {
    return this._indexBuffers.get(indices);
  }

  /**
   * Gets the texture of a texture reader.
   *
   * @param {TextureReader} textureReader The texture reader.
   * @returns {Texture|undefined} The texture, or <code>undefined</code> if it isn't loaded.
   * @ignore
   */
  getTexture(textureReader) {
    return textureReader.texture;
  }

  /**
   * Gets the texture that packs the GPU-compatible properties of a property table.
   *
   * @param {PropertyTable} propertyTable The property table.
   * @returns {Texture|undefined} The texture, or <code>undefined</code> if the table has none.
   * @ignore
   */
  getPropertyTableTexture(propertyTable) {
    // @ts-expect-error Requires PropertyTable conversion to ES6 class.
    return propertyTable.texture;
  }

  /**
   * Gets the values retained in memory for an attribute or indices.
   *
   * @param {Attribute|Indices} attributeOrIndices The attribute or indices.
   * @returns {TypedArray|undefined} The values, or <code>undefined</code> if none are retained.
   * @ignore
   */
  getTypedArray(attributeOrIndices) {
    return this._typedArrays.get(attributeOrIndices);
  }

  /**
   * Gets the quantization of an attribute's values.
   *
   * @param {Attribute} attribute The attribute.
   * @returns {Quantization|undefined} The quantization, or <code>undefined</code> if the values aren't quantized.
   * @ignore
   */
  getQuantization(attribute) {
    return this._quantizations.get(attribute) ?? attribute.quantization;
  }

  /**
   * Gets the datatype of indices' values.
   *
   * @param {Indices} indices The indices.
   * @returns {IndexDatatype} The index datatype.
   * @ignore
   */
  getIndexDatatype(indices) {
    return this._indexDatatypes.get(indices) ?? indices.indexDatatype;
  }

  /**
   * Gets the layout of an attribute's values in its vertex buffer, or in its
   * retained typed array when it has no vertex buffer.
   *
   * @param {Attribute} attribute The attribute.
   * @returns {VertexLayout} The layout.
   * @ignore
   */
  getVertexLayout(attribute) {
    return (
      this._vertexLayouts.get(attribute) ?? {
        byteOffset: attribute.byteOffset,
        byteStride: attribute.byteStride,
      }
    );
  }

  /**
   * Replaces the values retained in memory for an attribute. The retained
   * values may be shared with other models, so they're replaced rather than
   * modified.
   *
   * @param {Attribute} attribute The attribute.
   * @param {Uint8Array|Int8Array|Uint16Array|Int16Array|Uint32Array|Int32Array|Float32Array} typedArray The new values.
   * @ignore
   */
  setTypedArray(attribute, typedArray) {
    this._typedArrays.set(attribute, typedArray);
  }

  /**
   * Releases the values retained in memory for an attribute or indices, once
   * they're no longer needed.
   *
   * @param {Attribute|Indices} attributeOrIndices The attribute or indices.
   * @ignore
   */
  releaseTypedArray(attributeOrIndices) {
    this._typedArrays.delete(attributeOrIndices);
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
   * Destroys the GPU resources, and the loader that produced the component tree.
   *
   * @ignore
   */
  destroy() {
    releaseResources(this);

    this._modelSource.destroy();

    return destroyObject(this);
  }
}

/**
 * Stops processing after a failure, and releases the loaders and buffers.
 *
 * @param {ModelGpuResources} gpuResources
 * @private
 */
function fail(gpuResources) {
  gpuResources._failed = true;
  releaseResources(gpuResources);
}

/**
 * @param {ModelGpuResources} gpuResources
 * @private
 */
function releaseResources(gpuResources) {
  for (const bufferLoader of gpuResources._bufferLoaders) {
    if (!bufferLoader.isDestroyed()) {
      ResourceCache.unload(bufferLoader);
    }
  }
  gpuResources._bufferLoaders.length = 0;
  gpuResources._bufferCallbacks.length = 0;

  for (const dataLoader of gpuResources._dataLoaders.keys()) {
    if (!dataLoader.isDestroyed()) {
      ResourceCache.unload(dataLoader);
    }
  }
  gpuResources._dataLoaders.clear();

  destroyBuffers(gpuResources._createdBuffers);
}

/**
 * Calls a function for each attribute and indices of the component tree, with
 * the information needed to decide their usage.
 *
 * @param {Components} components
 * @param {function(Attribute, Primitive|undefined, Instances|undefined, boolean): void} attributeCallback Called with an attribute, with its primitive for vertex attributes or its instances for instance attributes, and whether its positions are drawn with instances.
 * @param {function(Indices, Primitive): void} indicesCallback Called with indices and their primitive.
 * @private
 */
function forEachGeometry(components, attributeCallback, indicesCallback) {
  const nodes = components.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const instances = node.instances;
    const hasInstances = defined(instances);

    const primitives = node.primitives;
    for (let j = 0; j < primitives.length; j++) {
      const primitive = primitives[j];
      for (const attribute of primitive.attributes) {
        attributeCallback(attribute, primitive, undefined, hasInstances);
      }

      // Morph target positions are projected to 2D even when the node has instances
      for (const morphTarget of primitive.morphTargets) {
        for (const attribute of morphTarget.attributes) {
          attributeCallback(attribute, primitive, undefined, false);
        }
      }

      if (defined(primitive.outlineCoordinates)) {
        attributeCallback(
          primitive.outlineCoordinates,
          primitive,
          undefined,
          hasInstances,
        );
      }

      if (defined(primitive.indices)) {
        indicesCallback(primitive.indices, primitive);
      }
    }

    if (hasInstances) {
      for (const attribute of instances.attributes) {
        attributeCallback(attribute, undefined, instances, true);
      }
    }
  }
}

/**
 * @param {ModelGpuResources} gpuResources
 * @private
 */
function acquireDataLoaders(gpuResources) {
  const dataLoaders = gpuResources._dataLoaders;
  /** @param {GltfVertexDataLoader|GltfIndexDataLoader|undefined} dataLoader */
  const acquire = (dataLoader) => {
    if (defined(dataLoader) && !dataLoaders.has(dataLoader)) {
      dataLoaders.set(dataLoader, 0);
      ResourceCache.get(dataLoader.cacheKey);
    }
  };

  forEachGeometry(
    gpuResources._components,
    (attribute) => acquire(attribute.vertexDataLoader),
    (indices) => acquire(indices.indexDataLoader),
  );
}

/**
 * Decides the usage of each attribute and indices, and requests their
 * buffers and retained values.
 *
 * @param {ModelGpuResources} gpuResources
 * @param {FrameState} frameState
 * @private
 */
function requestGeometry(gpuResources, frameState) {
  forEachGeometry(
    gpuResources._components,
    (attribute, primitive, instances, hasInstances) => {
      let usage;
      if (defined(instances)) {
        usage = getInstanceAttributeUsage(
          gpuResources,
          attribute,
          instances,
          frameState,
        );
      } else {
        usage = getAttributeUsage(
          gpuResources,
          attribute,
          primitive,
          hasInstances,
          frameState,
        );
      }
      requestAttribute(gpuResources, attribute, usage, frameState);
    },
    (indices, primitive) => {
      const usage = getIndicesUsage(gpuResources, primitive, frameState);
      requestIndices(gpuResources, indices, usage, frameState);
    },
  );

  Promise.all(gpuResources._typedArrayPromises)
    .then(() => {
      gpuResources._typedArraysLoaded = true;
    })
    .catch((error) => {
      gpuResources._error = error;
    });
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {Attribute} attribute
 * @param {Primitive} primitive
 * @param {boolean} hasInstances
 * @param {FrameState} frameState
 * @returns {GpuResourceUsage}
 * @private
 */
function getAttributeUsage(
  gpuResources,
  attribute,
  primitive,
  hasInstances,
  frameState,
) {
  const webgl2 = frameState.context.webgl2;
  const projectTo2D = gpuResources._projectTo2D && !frameState.scene3DOnly;
  const semantic = attribute.semantic;

  if (attribute === primitive.outlineCoordinates) {
    return { loadBuffer: true, loadTypedArray: false };
  }

  const isPositionAttribute = semantic === VertexAttributeSemantic.POSITION;
  const isFeatureIdAttribute = semantic === VertexAttributeSemantic.FEATURE_ID;

  const loadTypedArrayFor2D =
    isPositionAttribute && !hasInstances && projectTo2D;
  const loadTypedArrayForPicking =
    isPositionAttribute && gpuResources._enablePick && !webgl2;
  const loadTypedArrayForClassification =
    gpuResources._loadForClassification && isFeatureIdAttribute;

  return {
    loadBuffer: true,
    loadTypedArray:
      loadTypedArrayFor2D ||
      loadTypedArrayForPicking ||
      loadTypedArrayForClassification,
  };
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {Attribute} attribute
 * @param {Instances} instances
 * @param {FrameState} frameState
 * @returns {GpuResourceUsage}
 * @private
 */
function getInstanceAttributeUsage(
  gpuResources,
  attribute,
  instances,
  frameState,
) {
  const semantic = attribute.semantic;
  const isTransformAttribute =
    semantic === InstanceAttributeSemantic.TRANSLATION ||
    semantic === InstanceAttributeSemantic.ROTATION ||
    semantic === InstanceAttributeSemantic.SCALE;
  const isTranslationAttribute =
    semantic === InstanceAttributeSemantic.TRANSLATION;

  // Load the attributes as typed arrays only if:
  // - the instances have rotations. This only applies to the transform attributes,
  //   since The instance matrices are computed on the CPU. This avoids the
  //   expensive quaternion -> rotation matrix conversion in the shader.
  // - GPU instancing is not supported.
  const hasRotation = hasInstanceRotation(instances);
  const loadAsTypedArrayOnly =
    (hasRotation && isTransformAttribute) ||
    !frameState.context.instancedArrays;
  const loadTypedArrayForPicking =
    gpuResources._enablePick && !frameState.context.webgl2;

  // Load the translations as a typed array in addition to the buffer if
  // - the attribute does not have a min and max. The values will be used
  //   for computing an accurate bounding volume.
  // - the model will be projected to 2D.
  const hasTranslationMinMax = defined(attribute.min) && defined(attribute.max);
  const loadFor2D = gpuResources._projectTo2D && !frameState.scene3DOnly;
  const loadTranslationAsTypedArray =
    isTranslationAttribute &&
    (!hasTranslationMinMax || loadFor2D || loadTypedArrayForPicking);

  return {
    loadBuffer: !loadAsTypedArrayOnly,
    loadTypedArray: loadAsTypedArrayOnly || loadTranslationAsTypedArray,
  };
}

/**
 * @param {Instances} instances
 * @returns {boolean}
 * @private
 */
function hasInstanceRotation(instances) {
  for (const attribute of instances.attributes) {
    if (attribute.semantic === InstanceAttributeSemantic.ROTATION) {
      return true;
    }
  }
  return false;
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {Primitive} primitive
 * @param {FrameState} frameState
 * @returns {GpuResourceUsage}
 * @private
 */
function getIndicesUsage(gpuResources, primitive, frameState) {
  let hasFeatureIds = false;
  for (const attribute of primitive.attributes) {
    if (attribute.semantic === VertexAttributeSemantic.FEATURE_ID) {
      hasFeatureIds = true;
    }
  }

  // Load the index buffer as a typed array to generate wireframes or pick in WebGL1.
  const loadForCpuOperations =
    (gpuResources._enableDebugWireframe || gpuResources._enablePick) &&
    !frameState.context.webgl2;

  // Load the index buffer as a typed array to batch features together for classification.
  const loadForClassification =
    gpuResources._loadForClassification && hasFeatureIds;

  const hasEdgeVisibility = defined(primitive.edgeVisibility);

  return {
    loadBuffer: true,
    loadTypedArray:
      loadForCpuOperations || loadForClassification || hasEdgeVisibility,
  };
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {Attribute} attribute
 * @param {GpuResourceUsage} usage
 * @param {FrameState} frameState
 * @private
 */
function requestAttribute(gpuResources, attribute, usage, frameState) {
  const vertexDataLoader = attribute.vertexDataLoader;
  if (defined(vertexDataLoader)) {
    if (usage.loadBuffer) {
      const vertexBufferLoader = ResourceCache.getVertexBufferLoader({
        vertexDataLoader: vertexDataLoader,
        frameState: frameState,
        asynchronous: gpuResources._asynchronous,
      });
      startDataLoaderUse(gpuResources, vertexDataLoader);
      addBufferLoader(gpuResources, vertexBufferLoader, () => {
        gpuResources._vertexBuffers.set(attribute, vertexBufferLoader.buffer);
        if (defined(vertexBufferLoader.quantization)) {
          gpuResources._quantizations.set(
            attribute,
            vertexBufferLoader.quantization,
          );
        }
        finishDataLoaderUse(gpuResources, vertexDataLoader);
      });
    }

    if (usage.loadTypedArray) {
      startDataLoaderUse(gpuResources, vertexDataLoader);
      gpuResources._typedArrayPromises.push(
        loadAttributeTypedArray(
          gpuResources,
          attribute,
          vertexDataLoader,
          usage.loadBuffer,
        ),
      );
    }
    return;
  }

  const typedArray = attribute.typedArray;
  if (!defined(typedArray)) {
    return;
  }

  // Values held in memory move from the tree into this object
  attribute.typedArray = undefined;

  if (usage.loadBuffer) {
    let buffer = gpuResources._createdVertexBuffers.get(typedArray);
    if (!defined(buffer)) {
      buffer = Buffer.createVertexBuffer({
        typedArray: typedArray,
        context: frameState.context,
        usage: BufferUsage.STATIC_DRAW,
      });
      buffer.vertexArrayDestroyable = false;
      gpuResources._createdVertexBuffers.set(typedArray, buffer);
      gpuResources._createdBuffers.push(buffer);
    }
    gpuResources._vertexBuffers.set(attribute, buffer);
  }

  if (usage.loadTypedArray) {
    gpuResources._typedArrays.set(attribute, typedArray);
  }
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {Indices} indices
 * @param {GpuResourceUsage} usage
 * @param {FrameState} frameState
 * @private
 */
function requestIndices(gpuResources, indices, usage, frameState) {
  const indexDataLoader = indices.indexDataLoader;
  if (defined(indexDataLoader)) {
    if (usage.loadBuffer) {
      const indexBufferLoader = ResourceCache.getIndexBufferLoader({
        indexDataLoader: indexDataLoader,
        frameState: frameState,
        asynchronous: gpuResources._asynchronous,
      });
      startDataLoaderUse(gpuResources, indexDataLoader);
      addBufferLoader(gpuResources, indexBufferLoader, () => {
        gpuResources._indexBuffers.set(indices, indexBufferLoader.buffer);
        gpuResources._indexDatatypes.set(
          indices,
          indexBufferLoader.indexDatatype,
        );
        finishDataLoaderUse(gpuResources, indexDataLoader);
      });
    }

    if (usage.loadTypedArray) {
      startDataLoaderUse(gpuResources, indexDataLoader);
      gpuResources._typedArrayPromises.push(
        loadIndicesTypedArray(gpuResources, indices, indexDataLoader),
      );
    }
    return;
  }

  const typedArray = indices.typedArray;
  if (!defined(typedArray)) {
    return;
  }

  // Values held in memory move from the tree into this object
  indices.typedArray = undefined;

  if (usage.loadBuffer) {
    let buffer = gpuResources._createdIndexBuffers.get(typedArray);
    if (!defined(buffer)) {
      buffer = Buffer.createIndexBuffer({
        typedArray: typedArray,
        context: frameState.context,
        usage: BufferUsage.STATIC_DRAW,
        indexDatatype: indices.indexDatatype,
      });
      buffer.vertexArrayDestroyable = false;
      gpuResources._createdIndexBuffers.set(typedArray, buffer);
      gpuResources._createdBuffers.push(buffer);
    }
    gpuResources._indexBuffers.set(indices, buffer);
  }

  if (usage.loadTypedArray) {
    gpuResources._typedArrays.set(indices, typedArray);
  }
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {any} bufferLoader
 * @param {function(): void} callback Called once the buffer loader is ready.
 * @private
 */
function addBufferLoader(gpuResources, bufferLoader, callback) {
  gpuResources._bufferLoaders.push(bufferLoader);
  gpuResources._bufferCallbacks.push(callback);
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {Attribute} attribute
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @param {boolean} hasBuffer
 * @returns {Promise<void>}
 * @private
 */
async function loadAttributeTypedArray(
  gpuResources,
  attribute,
  vertexDataLoader,
  hasBuffer,
) {
  await vertexDataLoader.load();
  if (gpuResources.isDestroyed() || vertexDataLoader.isDestroyed()) {
    return;
  }

  gpuResources._typedArrays.set(
    attribute,
    vertexDataLoader.getPackedTypedArray(attribute),
  );
  if (defined(vertexDataLoader.quantization)) {
    gpuResources._quantizations.set(attribute, vertexDataLoader.quantization);
  }

  if (!hasBuffer) {
    // Without a buffer, the values are only available tightly packed
    gpuResources._vertexLayouts.set(attribute, packedLayout);
  }

  finishDataLoaderUse(gpuResources, vertexDataLoader);
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {Indices} indices
 * @param {GltfIndexDataLoader} indexDataLoader
 * @returns {Promise<void>}
 * @private
 */
async function loadIndicesTypedArray(gpuResources, indices, indexDataLoader) {
  await indexDataLoader.load();
  if (gpuResources.isDestroyed() || indexDataLoader.isDestroyed()) {
    return;
  }

  gpuResources._indexDatatypes.set(indices, indexDataLoader.indexDatatype);
  gpuResources._typedArrays.set(indices, indexDataLoader.typedArray);

  finishDataLoaderUse(gpuResources, indexDataLoader);
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {GltfVertexDataLoader|GltfIndexDataLoader} dataLoader
 * @private
 */
function startDataLoaderUse(gpuResources, dataLoader) {
  const dataLoaders = gpuResources._dataLoaders;
  dataLoaders.set(dataLoader, dataLoaders.get(dataLoader) + 1);
}

/**
 * Releases a data loader once its buffers and retained values exist.
 *
 * @param {ModelGpuResources} gpuResources
 * @param {GltfVertexDataLoader|GltfIndexDataLoader} dataLoader
 * @private
 */
function finishDataLoaderUse(gpuResources, dataLoader) {
  const dataLoaders = gpuResources._dataLoaders;
  if (!dataLoaders.has(dataLoader)) {
    // Already released after a failure
    return;
  }

  const pendingUses = dataLoaders.get(dataLoader) - 1;
  if (pendingUses > 0) {
    dataLoaders.set(dataLoader, pendingUses);
    return;
  }

  dataLoaders.delete(dataLoader);
  ResourceCache.unload(dataLoader);
}

/**
 * @param {ModelGpuResources} gpuResources
 * @param {FrameState} frameState
 * @returns {boolean} Whether the buffers and retained values are ready.
 * @private
 */
function processGeometry(gpuResources, frameState) {
  let ready = true;
  const bufferLoaders = gpuResources._bufferLoaders;
  const bufferCallbacks = gpuResources._bufferCallbacks;
  for (let i = 0; i < bufferLoaders.length; i++) {
    const bufferReady = bufferLoaders[i].process(frameState);
    const callback = bufferCallbacks[i];
    if (bufferReady && defined(callback)) {
      callback();
      bufferCallbacks[i] = undefined;
    }
    ready = ready && bufferReady;
  }

  return ready && gpuResources._typedArraysLoaded;
}

/**
 * @param {Buffer[]} buffers
 * @private
 */
function destroyBuffers(buffers) {
  for (const buffer of buffers) {
    if (!buffer.isDestroyed()) {
      buffer.destroy();
    }
  }
  buffers.length = 0;
}

export default ModelGpuResources;
