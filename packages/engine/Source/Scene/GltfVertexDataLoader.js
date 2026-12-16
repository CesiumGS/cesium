// @ts-check

import { Check, DeveloperError, Frozen, defined } from "@cesium/core";
import ResourceLoader from "./ResourceLoader.js";
import ResourceLoaderState from "./ResourceLoaderState.js";

/** @import { TypedArray } from "@cesium/core"; */
/** @import { Gltf2, KHR_draco_mesh_compression, KHR_gaussian_splatting_compression_spz_2 } from "@cesium/gltf"; */
/** @import Resource from "../Core/Resource.js"; */
/** @import { Quantization } from "./ModelComponents.js"; */
/** @import ResourceCache from "./ResourceCache.js"; */

/**
 * Loads the values of a vertex attribute from a glTF buffer view, or from Draco or SPZ data.
 * <p>
 * Implements the {@link ResourceLoader} interface.
 * </p>
 *
 * @private
 */
class GltfVertexDataLoader extends ResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {ResourceCache} options.resourceCache The {@link ResourceCache} (to avoid circular dependencies).
   * @param {Gltf2} options.gltf The glTF JSON.
   * @param {Resource} options.gltfResource The {@link Resource} containing the glTF.
   * @param {Resource} options.baseResource The {@link Resource} that paths in the glTF JSON are relative to.
   * @param {number} [options.bufferViewId] The bufferView ID containing the vertex attribute values.
   * @param {Gltf2.Mesh.Primitive} [options.primitive] The primitive containing the Draco extension.
   * @param {KHR_draco_mesh_compression.Mesh.Primitive} [options.draco] The Draco extension object.
   * @param {KHR_gaussian_splatting_compression_spz_2.Mesh.Primitive} [options.spz] The SPZ extension object.
   * @param {string} [options.attributeSemantic] The attribute semantic, e.g. POSITION or NORMAL.
   * @param {number} [options.accessorId] The accessor id.
   * @param {string} [options.cacheKey] The cache key of the resource.
   *
   * @exception {DeveloperError} Exactly one vertex buffer source must be effective: options.bufferViewId, options.spz, or options.draco for options.attributeSemantic.
   * @exception {DeveloperError} When options.draco is defined options.attributeSemantic must also be defined.
   * @exception {DeveloperError} When options.draco is defined options.accessorId must also be defined.
   */
  constructor(options) {
    super();

    options = options ?? Frozen.EMPTY_OBJECT;
    const resourceCache = options.resourceCache;
    const gltf = options.gltf;
    const gltfResource = options.gltfResource;
    const baseResource = options.baseResource;
    const bufferViewId = options.bufferViewId;
    const primitive = options.primitive;
    const draco = options.draco;
    const attributeSemantic = options.attributeSemantic;
    const accessorId = options.accessorId;
    const cacheKey = options.cacheKey;
    const spz = options.spz;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.func("options.resourceCache", resourceCache);
    Check.typeOf.object("options.gltf", gltf);
    Check.typeOf.object("options.gltfResource", gltfResource);
    Check.typeOf.object("options.baseResource", baseResource);

    const hasBufferViewId = defined(bufferViewId);
    const hasPrimitive = defined(primitive);
    const hasDraco = hasDracoCompression(draco, attributeSemantic);
    const hasAttributeSemantic = defined(attributeSemantic);
    const hasAccessorId = defined(accessorId);
    const hasSpz = defined(spz);
    const sourceCount =
      Number(hasBufferViewId) + Number(hasDraco) + Number(hasSpz);
    if (sourceCount !== 1) {
      throw new DeveloperError(
        "Exactly one vertex buffer source must be effective: options.bufferViewId, options.spz, or options.draco for options.attributeSemantic.",
      );
    }

    if (hasDraco && !hasAttributeSemantic) {
      throw new DeveloperError(
        "When options.draco is defined options.attributeSemantic must also be defined.",
      );
    }

    if (hasDraco && !hasAccessorId) {
      throw new DeveloperError(
        "When options.draco is defined options.accessorId must also be defined.",
      );
    }

    if (hasDraco && !hasPrimitive) {
      throw new DeveloperError(
        "When options.draco is defined options.primitive must also be defined.",
      );
    }

    if (hasDraco) {
      Check.typeOf.object("options.primitive", primitive);
      Check.typeOf.object("options.draco", draco);
      Check.typeOf.string("options.attributeSemantic", attributeSemantic);
      Check.typeOf.number("options.accessorId", accessorId);
    }

    //>>includeEnd('debug');

    this._resourceCache = resourceCache;
    this._gltfResource = gltfResource;
    this._baseResource = baseResource;
    this._gltf = gltf;
    this._bufferViewId = bufferViewId;
    this._primitive = primitive;
    this._draco = draco;
    this._spz = spz;
    this._attributeSemantic = attributeSemantic;
    this._accessorId = accessorId;
    this._cacheKey = cacheKey;
    this._bufferViewLoader = undefined;
    this._dracoLoader = undefined;
    this._quantization = undefined;
    /** @type {TypedArray} */
    this._typedArray = undefined;
    this._state = ResourceLoaderState.UNLOADED;
    this._promise = undefined;
  }

  /**
   * The cache key of the resource.
   *
   *
   * @type {string}
   * @readonly
   * @ignore
   */
  get cacheKey() {
    return this._cacheKey;
  }

  /**
   * The vertex attribute values: the bytes of the buffer view, or the decoded Draco or SPZ values.
   *
   *
   * @type {TypedArray}
   * @readonly
   * @ignore
   */
  get typedArray() {
    return this._typedArray;
  }

  /**
   * Information about the quantized vertex attribute after Draco decode.
   *
   *
   * @type {Quantization}
   * @readonly
   * @ignore
   */
  get quantization() {
    return this._quantization;
  }

  /**
   * Loads the resource.
   * @returns {Promise<GltfVertexDataLoader>} A promise which resolves to the loader when the resource loading is completed.
   * @ignore
   */
  async load() {
    if (defined(this._promise)) {
      return this._promise;
    }

    if (defined(this._spz)) {
      this._promise = loadFromSpz(this);
      return this._promise;
    }

    if (hasDracoCompression(this._draco, this._attributeSemantic)) {
      this._promise = loadFromDraco(this);
      return this._promise;
    }

    this._promise = loadFromBufferView(this);
    return this._promise;
  }

  /**
   * Unloads the resource.
   * @ignore
   */
  unload() {
    const resourceCache = this._resourceCache;

    if (
      defined(this._bufferViewLoader) &&
      !this._bufferViewLoader.isDestroyed()
    ) {
      resourceCache.unload(this._bufferViewLoader);
    }

    if (defined(this._dracoLoader)) {
      resourceCache.unload(this._dracoLoader);
    }

    if (defined(this._spzLoader)) {
      resourceCache.unload(this._spzLoader);
    }

    this._bufferViewLoader = undefined;
    this._dracoLoader = undefined;
    this._spzLoader = undefined;
    this._typedArray = undefined;
    this._gltf = undefined;
    this._primitive = undefined;
  }
}

/**
 * @param {KHR_draco_mesh_compression.Mesh.Primitive} draco The Draco extension object.
 * @param {string} semantic The attribute semantic.
 * @returns {boolean} <code>true</code> if the Draco extension compresses the attribute.
 * @private
 */
function hasDracoCompression(draco, semantic) {
  return (
    defined(draco) &&
    defined(draco.attributes) &&
    defined(draco.attributes[semantic])
  );
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader The loader.
 * @returns {Promise<GltfVertexDataLoader>} A promise which resolves to the loader when the SPZ data is decoded.
 * @private
 */
async function loadFromSpz(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.LOADING;
  const resourceCache = vertexDataLoader._resourceCache;
  try {
    const spzLoader = resourceCache.getSpzLoader({
      gltf: vertexDataLoader._gltf,
      primitive: vertexDataLoader._primitive,
      spz: vertexDataLoader._spz,
      gltfResource: vertexDataLoader._gltfResource,
      baseResource: vertexDataLoader._baseResource,
    });
    vertexDataLoader._spzLoader = spzLoader;
    await spzLoader.load();

    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    processSpz(vertexDataLoader);
    return vertexDataLoader;
  } catch (error) {
    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    handleError(vertexDataLoader, error);
  }
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader The loader.
 * @private
 */
function processSpz(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.READY;
  const spzLoader = vertexDataLoader._spzLoader;
  vertexDataLoader._typedArray =
    spzLoader.vertexAttributes[vertexDataLoader._attributeSemantic];
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader The loader.
 * @returns {Promise<GltfVertexDataLoader>} A promise which resolves to the loader when the Draco data is decoded.
 * @private
 */
async function loadFromDraco(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.LOADING;
  const resourceCache = vertexDataLoader._resourceCache;
  try {
    const dracoLoader = resourceCache.getDracoLoader({
      gltf: vertexDataLoader._gltf,
      primitive: vertexDataLoader._primitive,
      draco: vertexDataLoader._draco,
      gltfResource: vertexDataLoader._gltfResource,
      baseResource: vertexDataLoader._baseResource,
    });
    vertexDataLoader._dracoLoader = dracoLoader;
    await dracoLoader.load();

    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    processDraco(vertexDataLoader);
    return vertexDataLoader;
  } catch (error) {
    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    handleError(vertexDataLoader, error);
  }
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader The loader.
 * @private
 */
function processDraco(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.READY;
  const dracoLoader = vertexDataLoader._dracoLoader;

  const attributeSemantic = vertexDataLoader._attributeSemantic;
  vertexDataLoader._typedArray =
    dracoLoader.vertexAttributes[attributeSemantic];
  vertexDataLoader._quantization = dracoLoader.quantizations[attributeSemantic];
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader The loader.
 * @returns {Promise<GltfVertexDataLoader>} A promise which resolves to the loader when the buffer view is loaded.
 * @private
 */
async function loadFromBufferView(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.LOADING;
  const resourceCache = vertexDataLoader._resourceCache;
  try {
    const bufferViewLoader = resourceCache.getBufferViewLoader({
      gltf: vertexDataLoader._gltf,
      bufferViewId: vertexDataLoader._bufferViewId,
      gltfResource: vertexDataLoader._gltfResource,
      baseResource: vertexDataLoader._baseResource,
    });
    vertexDataLoader._bufferViewLoader = bufferViewLoader;
    await bufferViewLoader.load();

    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    vertexDataLoader._typedArray = bufferViewLoader.typedArray;
    vertexDataLoader._state = ResourceLoaderState.READY;
    return vertexDataLoader;
  } catch (error) {
    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    handleError(vertexDataLoader, error);
  }
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader The loader.
 * @param {Error} error The error that caused the failure.
 * @private
 */
function handleError(vertexDataLoader, error) {
  vertexDataLoader.unload();
  vertexDataLoader._state = ResourceLoaderState.FAILED;
  const errorMessage = "Failed to load vertex data";
  throw vertexDataLoader.getError(errorMessage, error);
}

export default GltfVertexDataLoader;
