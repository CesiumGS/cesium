// @ts-check

import {
  AttributeType,
  Check,
  ComponentDatatype,
  DeveloperError,
  Frozen,
  Math as CesiumMath,
  defined,
} from "@cesium/core";
import { getComponentReader } from "@cesium/gltf";
import ModelComponents from "./ModelComponents.js";
import ResourceLoader from "./ResourceLoader.js";
import ResourceLoaderState from "./ResourceLoaderState.js";

/** @import { TypedArray } from "@cesium/core"; */
/** @import Resource from "../Core/Resource.js"; */
/** @import { Attribute, Quantization } from "./ModelComponents.js"; */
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
   * @param {object} options.gltf The glTF JSON.
   * @param {Resource} options.gltfResource The {@link Resource} containing the glTF.
   * @param {Resource} options.baseResource The {@link Resource} that paths in the glTF JSON are relative to.
   * @param {number} [options.bufferViewId] The bufferView ID containing the vertex attribute values.
   * @param {object} [options.primitive] The primitive containing the Draco extension.
   * @param {object} [options.draco] The Draco extension object.
   * @param {object} [options.spz] The SPZ extension object.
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
    this._primitive = primitive;
    this._draco = draco;
    this._spz = spz;
    this._attributeSemantic = attributeSemantic;
    this._accessorId = accessorId;
    this._cacheKey = cacheKey;
    this._bufferViewLoader = undefined;
    this._dracoLoader = undefined;
    this._spzLoader = undefined;
    if (defined(spz)) {
      this._spzLoader = resourceCache.getSpzLoader({
        gltf: gltf,
        primitive: primitive,
        spz: spz,
        gltfResource: gltfResource,
        baseResource: baseResource,
      });
    } else if (hasDracoCompression(draco, attributeSemantic)) {
      this._dracoLoader = resourceCache.getDracoLoader({
        gltf: gltf,
        primitive: primitive,
        draco: draco,
        gltfResource: gltfResource,
        baseResource: baseResource,
      });
    } else {
      this._bufferViewLoader = resourceCache.getBufferViewLoader({
        gltf: gltf,
        bufferViewId: bufferViewId,
        gltfResource: gltfResource,
        baseResource: baseResource,
      });
    }
    this._quantization = undefined;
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
   * @type {Uint8Array|Float32Array}
   * @readonly
   * @private
   */
  get typedArray() {
    return this._typedArray;
  }

  /**
   * Information about the quantized vertex attribute after Draco decode.
   *
   *
   * @type {ModelComponents.Quantization}
   * @readonly
   * @private
   */
  get quantization() {
    return this._quantization;
  }

  /**
   * Returns the loaded values of an attribute, tightly packed. Values from a
   * buffer view are copied out of it, using the attribute's layout; decoded
   * Draco or SPZ values are returned as a view of the decoded data.
   *
   * @param {Attribute} attribute The attribute whose values this loader holds.
   * @returns {TypedArray|undefined} The packed values, or <code>undefined</code> if the decoded SPZ data has none for the attribute.
   * @private
   */
  getPackedTypedArray(attribute) {
    const typedArray = this._typedArray;
    if (
      !defined(this._spz) &&
      !hasDracoCompression(this._draco, this._attributeSemantic)
    ) {
      return getPackedTypedArray(typedArray, attribute);
    }

    if (!defined(typedArray)) {
      return undefined;
    }

    const componentDatatype =
      this._quantization?.componentDatatype ?? attribute.componentDatatype;
    // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
    return ComponentDatatype.createArrayBufferView(
      componentDatatype,
      typedArray.buffer,
      typedArray.byteOffset,
      typedArray.byteLength /
        // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
        ComponentDatatype.getSizeInBytes(componentDatatype),
    );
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
    this._quantization = undefined;
    this._gltf = undefined;
    this._primitive = undefined;
  }
}

/**
 * Copies values laid out in bytes into a tightly packed typed array, so the
 * bytes' <code>ArrayBuffer</code> can be freed.
 *
 * @param {Uint8Array} bytes The bytes containing the values, such as a buffer view.
 * @param {object} layout The layout of the values, such as an attribute or accessor.
 * @param {number} [layout.byteOffset=0] The offset of the first value in the bytes.
 * @param {number} [layout.byteStride] The number of bytes from the start of one element to the next. When undefined the elements are tightly packed.
 * @param {number} layout.count The number of elements.
 * @param {ComponentDatatype} layout.componentDatatype The datatype of the components.
 * @param {AttributeType} layout.type The type of the elements, e.g. <code>VEC3</code>.
 * @returns {TypedArray} The packed values.
 * @private
 */
function getPackedTypedArray(bytes, layout) {
  const { count, componentDatatype, type } = layout;
  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const componentCount = AttributeType.getNumberOfComponents(type);
  const componentByteLength =
    // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
    ComponentDatatype.getSizeInBytes(componentDatatype);
  const elementByteLength = componentByteLength * componentCount;
  const byteStride = layout.byteStride ?? elementByteLength;
  const componentsLength = count * componentCount;
  let byteOffset = bytes.byteOffset + (layout.byteOffset ?? 0);

  if (byteStride === elementByteLength) {
    const copy = bytes.buffer.slice(
      byteOffset,
      byteOffset + componentsLength * componentByteLength,
    );
    // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
    return ComponentDatatype.createArrayBufferView(
      componentDatatype,
      copy,
      0,
      componentsLength,
    );
  }

  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const packed = ComponentDatatype.createTypedArray(
    componentDatatype,
    componentsLength,
  );
  const dataView = new DataView(bytes.buffer);
  const components = new Array(componentCount);
  const componentReader = getComponentReader(componentDatatype);
  for (let i = 0; i < count; ++i) {
    componentReader(dataView, byteOffset, componentCount, components);
    for (let j = 0; j < componentCount; ++j) {
      packed[i * componentCount + j] = components[j];
    }
    byteOffset += byteStride;
  }

  return packed;
}

/**
 * @param {Object<string, any>|undefined} draco
 * @param {string|undefined} semantic
 * @returns {boolean}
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
 * @param {{quantizationBits: number, octEncoded: boolean, range: number, minValues: number[]}} dracoQuantization
 * @param {ComponentDatatype} componentDatatype
 * @param {number} componentCount
 * @param {AttributeType} type
 * @returns {Quantization}
 * @private
 */
function getQuantizationInformation(
  dracoQuantization,
  componentDatatype,
  componentCount,
  type,
) {
  const quantizationBits = dracoQuantization.quantizationBits;
  const normalizationRange = (1 << quantizationBits) - 1;
  const normalizationDivisor = 1.0 / normalizationRange;

  const quantization = new ModelComponents.Quantization();
  quantization.componentDatatype = componentDatatype;
  quantization.octEncoded = dracoQuantization.octEncoded;
  quantization.octEncodedZXY = true;
  quantization.type = type;

  if (quantization.octEncoded) {
    quantization.type = AttributeType.VEC2;
    quantization.normalizationRange = normalizationRange;
  } else {
    // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
    const MathType = AttributeType.getMathType(type);
    if (MathType === Number) {
      const dimensions = dracoQuantization.range;
      quantization.quantizedVolumeOffset = dracoQuantization.minValues[0];
      quantization.quantizedVolumeDimensions = dimensions;
      quantization.normalizationRange = normalizationRange;
      quantization.quantizedVolumeStepSize = dimensions * normalizationDivisor;
    } else {
      quantization.quantizedVolumeOffset = MathType.unpack(
        dracoQuantization.minValues,
      );
      quantization.normalizationRange = MathType.unpack(
        new Array(componentCount).fill(normalizationRange),
      );
      const packedDimensions = new Array(componentCount).fill(
        dracoQuantization.range,
      );
      quantization.quantizedVolumeDimensions =
        MathType.unpack(packedDimensions);

      // Computing the step size
      const packedSteps = packedDimensions.map(function (dimension) {
        return dimension * normalizationDivisor;
      });
      quantization.quantizedVolumeStepSize = MathType.unpack(packedSteps);
    }
  }

  return quantization;
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @private
 */
async function loadFromSpz(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.LOADING;
  try {
    const spzLoader = vertexDataLoader._spzLoader;
    await spzLoader.load();

    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    processSpz(vertexDataLoader);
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
 * @param {string} attribute
 * @returns {string}
 * @private
 */
function getShAttributePrefix(attribute) {
  const prefix = attribute.startsWith("KHR_gaussian_splatting:")
    ? "KHR_gaussian_splatting:"
    : "_";
  return `${prefix}SH_DEGREE_`;
}

/**
 * @param {string} attribute
 * @returns {{l: number, n: number}}
 * @private
 */
function extractSHDegreeAndCoef(attribute) {
  const prefix = getShAttributePrefix(attribute);
  const separator = "_COEF_";

  const lStart = prefix.length;
  const coefIndex = attribute.indexOf(separator, lStart);

  const l = parseInt(attribute.slice(lStart, coefIndex), 10);
  const n = parseInt(attribute.slice(coefIndex + separator.length), 10);

  return { l, n };
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @private
 */
function processSpz(vertexDataLoader) {
  const spzLoader = vertexDataLoader._spzLoader;

  // @ts-expect-error Requires a type for GltfSpzLoader.decodedData.
  const gcloudData = spzLoader.decodedData.gcloud;

  if (vertexDataLoader._attributeSemantic === "POSITION") {
    vertexDataLoader._typedArray = gcloudData.positions;
  } else if (
    vertexDataLoader._attributeSemantic === "KHR_gaussian_splatting:SCALE" ||
    vertexDataLoader._attributeSemantic === "_SCALE"
  ) {
    vertexDataLoader._typedArray = gcloudData.scales;
  } else if (
    vertexDataLoader._attributeSemantic === "KHR_gaussian_splatting:ROTATION" ||
    vertexDataLoader._attributeSemantic === "_ROTATION"
  ) {
    vertexDataLoader._typedArray = gcloudData.rotations;
  } else if (vertexDataLoader._attributeSemantic === "COLOR_0") {
    const colors = gcloudData.colors;
    const alphas = gcloudData.alphas;
    vertexDataLoader._typedArray = new Uint8Array((colors.length / 3) * 4);
    for (let i = 0; i < colors.length / 3; i++) {
      vertexDataLoader._typedArray[i * 4] = CesiumMath.clamp(
        colors[i * 3] * 255.0,
        0.0,
        255.0,
      );
      vertexDataLoader._typedArray[i * 4 + 1] = CesiumMath.clamp(
        colors[i * 3 + 1] * 255.0,
        0.0,
        255.0,
      );
      vertexDataLoader._typedArray[i * 4 + 2] = CesiumMath.clamp(
        colors[i * 3 + 2] * 255.0,
        0.0,
        255.0,
      );
      vertexDataLoader._typedArray[i * 4 + 3] = CesiumMath.clamp(
        alphas[i] * 255.0,
        0.0,
        255.0,
      );
    }
  } else if (vertexDataLoader._attributeSemantic.includes("SH_DEGREE_")) {
    const { l, n } = extractSHDegreeAndCoef(
      vertexDataLoader._attributeSemantic,
    );
    const sphericalHarmonicDegree = gcloudData.shDegree;
    let stride = 0;
    const base = [0, 9, 24];
    switch (sphericalHarmonicDegree) {
      case 1:
        stride = 9;
        break;
      case 2:
        stride = 24;
        break;
      case 3:
        stride = 45;
        break;
    }
    const count = gcloudData.numPoints;
    const sh = gcloudData.sh;
    vertexDataLoader._typedArray = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const idx = i * stride + base[l - 1] + n * 3;
      vertexDataLoader._typedArray[i * 3] = sh[idx];
      vertexDataLoader._typedArray[i * 3 + 1] = sh[idx + 1];
      vertexDataLoader._typedArray[i * 3 + 2] = sh[idx + 2];
    }
  }
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @private
 */
async function loadFromDraco(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.LOADING;
  try {
    const dracoLoader = vertexDataLoader._dracoLoader;
    await dracoLoader.load();

    if (vertexDataLoader.isDestroyed()) {
      return;
    }

    processDraco(vertexDataLoader);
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
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @private
 */
function processDraco(vertexDataLoader) {
  const dracoLoader = vertexDataLoader._dracoLoader;

  // Get the typed array and quantization information
  // @ts-expect-error Requires a type for GltfDracoLoader.decodedData.
  const decodedVertexAttributes = dracoLoader.decodedData.vertexAttributes;
  const attributeSemantic = vertexDataLoader._attributeSemantic;
  const dracoAttribute = decodedVertexAttributes[attributeSemantic];
  const accessorId = vertexDataLoader._accessorId;
  const accessor = vertexDataLoader._gltf.accessors[accessorId];
  const type = accessor.type;
  const typedArray = dracoAttribute.array;
  const dracoQuantization = dracoAttribute.data.quantization;
  if (defined(dracoQuantization)) {
    vertexDataLoader._quantization = getQuantizationInformation(
      dracoQuantization,
      dracoAttribute.data.componentDatatype,
      dracoAttribute.data.componentsPerAttribute,
      type,
    );
  }

  vertexDataLoader._typedArray = new Uint8Array(
    typedArray.buffer,
    typedArray.byteOffset,
    typedArray.byteLength,
  );
}

/**
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @private
 */
async function loadFromBufferView(vertexDataLoader) {
  vertexDataLoader._state = ResourceLoaderState.LOADING;
  try {
    const bufferViewLoader = vertexDataLoader._bufferViewLoader;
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
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @param {Error} error
 * @private
 */
function handleError(vertexDataLoader, error) {
  vertexDataLoader.unload();
  vertexDataLoader._state = ResourceLoaderState.FAILED;
  const errorMessage = "Failed to load vertex data";
  throw vertexDataLoader.getError(errorMessage, error);
}

export { getPackedTypedArray };
export default GltfVertexDataLoader;
