// @ts-check

import {
  AttributeType,
  Check,
  ComponentDatatype,
  Frozen,
  defined,
} from "@cesium/core";
import DracoLoader from "./DracoLoader.js";
import ModelComponents from "./ModelComponents.js";
import ResourceLoader from "./ResourceLoader.js";
import ResourceLoaderState from "./ResourceLoaderState.js";
import VertexAttributeSemantic from "./VertexAttributeSemantic.js";

/** @import { TypedArray } from "@cesium/core"; */
/** @import { Gltf2, KHR_draco_mesh_compression } from "@cesium/gltf"; */
/** @import Resource from "../Core/Resource.js"; */
/** @import { DracoBufferViewDecodeParameters, DracoDecodedAttribute, DracoQuantization } from "./DracoLoader.js"; */
/** @import { Quantization } from "./ModelComponents.js"; */
/** @import ResourceCache from "./ResourceCache.js"; */

/**
 * Load a draco buffer from a glTF.
 * <p>
 * Implements the {@link ResourceLoader} interface.
 * </p>
 *
 * @private
 */
class GltfDracoLoader extends ResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {ResourceCache} options.resourceCache The {@link ResourceCache} (to avoid circular dependencies).
   * @param {Gltf2} options.gltf The glTF JSON.
   * @param {Gltf2.Mesh.Primitive} options.primitive The primitive containing the Draco extension.
   * @param {KHR_draco_mesh_compression.Mesh.Primitive} options.draco The Draco extension object.
   * @param {Resource} options.gltfResource The {@link Resource} containing the glTF.
   * @param {Resource} options.baseResource The {@link Resource} that paths in the glTF JSON are relative to.
   * @param {string} [options.cacheKey] The cache key of the resource.
   */
  constructor(options) {
    super();

    options = options ?? Frozen.EMPTY_OBJECT;
    const resourceCache = options.resourceCache;
    const gltf = options.gltf;
    const primitive = options.primitive;
    const draco = options.draco;
    const gltfResource = options.gltfResource;
    const baseResource = options.baseResource;
    const cacheKey = options.cacheKey;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.func("options.resourceCache", resourceCache);
    Check.typeOf.object("options.gltf", gltf);
    Check.typeOf.object("options.primitive", primitive);
    Check.typeOf.object("options.draco", draco);
    Check.typeOf.object("options.gltfResource", gltfResource);
    Check.typeOf.object("options.baseResource", baseResource);
    //>>includeEnd('debug');

    this._resourceCache = resourceCache;
    this._gltfResource = gltfResource;
    this._baseResource = baseResource;
    this._gltf = gltf;
    this._primitive = primitive;
    this._draco = draco;
    this._cacheKey = cacheKey;
    this._bufferViewLoader = undefined;
    this._indices = undefined;
    this._vertexAttributes = undefined;
    this._quantizations = undefined;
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
   * The decoded indices.
   *
   * @type {Uint16Array|Uint32Array}
   * @readonly
   * @ignore
   */
  get indices() {
    return this._indices;
  }

  /**
   * The decoded vertex attributes, by glTF attribute semantic.
   *
   * @type {Object<string, TypedArray>}
   * @readonly
   * @ignore
   */
  get vertexAttributes() {
    return this._vertexAttributes;
  }

  /**
   * The quantization of each decoded vertex attribute that is still quantized, by glTF attribute semantic.
   *
   * @type {Object<string, Quantization>}
   * @readonly
   * @ignore
   */
  get quantizations() {
    return this._quantizations;
  }

  /**
   * Loads and decodes the resource.
   * @returns {Promise<GltfDracoLoader>} A promise which resolves to the loader when the Draco data is decoded.
   * @ignore
   */
  async load() {
    if (defined(this._promise)) {
      return this._promise;
    }

    this._state = ResourceLoaderState.LOADING;
    this._promise = loadResources(this);
    return this._promise;
  }

  /**
   * Unloads the resource.
   * @ignore
   */
  unload() {
    if (defined(this._bufferViewLoader)) {
      this._resourceCache.unload(this._bufferViewLoader);
    }

    this._bufferViewLoader = undefined;
    this._indices = undefined;
    this._vertexAttributes = undefined;
    this._quantizations = undefined;
    this._gltf = undefined;
    this._primitive = undefined;
  }
}

/**
 * @param {GltfDracoLoader} loader The loader.
 * @returns {Promise<GltfDracoLoader>} A promise which resolves to the loader when the Draco data is decoded.
 * @private
 */
async function loadResources(loader) {
  const resourceCache = loader._resourceCache;
  try {
    const bufferViewLoader = resourceCache.getBufferViewLoader({
      gltf: loader._gltf,
      bufferViewId: loader._draco.bufferView,
      gltfResource: loader._gltfResource,
      baseResource: loader._baseResource,
    });
    loader._bufferViewLoader = bufferViewLoader;
    await bufferViewLoader.load();

    if (loader.isDestroyed()) {
      return;
    }

    const results = await DracoLoader.decodeBufferView(
      getDecodeOptions(loader, bufferViewLoader.typedArray),
      () => loader.isDestroyed(),
    );

    if (loader.isDestroyed()) {
      return;
    }

    const quantizations = getQuantizations(loader, results.attributeData);

    // Unload everything except the decoded data
    loader.unload();

    loader._indices = results.indexArray.typedArray;
    loader._vertexAttributes = getVertexAttributes(results.attributeData);
    loader._quantizations = quantizations;
    loader._state = ResourceLoaderState.READY;
    return loader;
  } catch (error) {
    if (loader.isDestroyed()) {
      return;
    }

    handleError(loader, error);
  }
}

/**
 * @param {GltfDracoLoader} dracoLoader The loader.
 * @param {Error} error The error that caused the failure.
 * @private
 */
function handleError(dracoLoader, error) {
  dracoLoader.unload();
  dracoLoader._state = ResourceLoaderState.FAILED;
  const errorMessage = "Failed to load Draco";
  throw dracoLoader.getError(errorMessage, error);
}

/**
 * @param {Object<string, DracoDecodedAttribute>} attributeData The decoded attributes, by glTF attribute semantic.
 * @returns {Object<string, TypedArray>} The decoded values of each vertex attribute, by glTF attribute semantic.
 * @private
 */
function getVertexAttributes(attributeData) {
  return Object.fromEntries(
    Object.entries(attributeData).map(([semantic, dracoAttribute]) => [
      semantic,
      dracoAttribute.array,
    ]),
  );
}

/**
 * @param {GltfDracoLoader} loader The loader.
 * @param {Object<string, DracoDecodedAttribute>} attributeData The decoded attributes, by glTF attribute semantic.
 * @returns {Object<string, Quantization>} The quantization of each vertex attribute that is still quantized, by glTF attribute semantic.
 * @private
 */
function getQuantizations(loader, attributeData) {
  const accessors = loader._gltf.accessors;
  const primitiveAttributes = loader._primitive.attributes;

  /** @type {Object<string, Quantization>} */
  const quantizations = {};
  for (const [semantic, dracoAttribute] of Object.entries(attributeData)) {
    const dracoQuantization = dracoAttribute.data.quantization;
    if (!defined(dracoQuantization)) {
      continue;
    }

    const accessor = accessors[primitiveAttributes[semantic]];
    quantizations[semantic] = getQuantizationInformation(
      dracoQuantization,
      dracoAttribute.data.componentDatatype,
      dracoAttribute.data.componentsPerAttribute,
      // AttributeType's values are the glTF accessor types
      /** @type {AttributeType} */ (accessor.type),
    );
  }

  return quantizations;
}

/**
 * @param {DracoQuantization} dracoQuantization The quantization of the decoded attribute.
 * @param {number} componentDatatype The {@link ComponentDatatype} of the quantized values.
 * @param {number} componentCount The number of components per value.
 * @param {AttributeType} type The type of the accessor.
 * @returns {Quantization} The quantization for dequantizing the values in the shader.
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
 * Gets the options for decoding the Draco buffer view.
 *
 * @param {GltfDracoLoader} loader The loader.
 * @param {Uint8Array} bufferViewTypedArray The Draco-compressed buffer view data.
 * @returns {DracoBufferViewDecodeParameters} The options for {@link DracoLoader.decodeBufferView}.
 * @private
 */
function getDecodeOptions(loader, bufferViewTypedArray) {
  const draco = loader._draco;
  const primitive = loader._primitive;
  const gltf = loader._gltf;
  const bufferViews = gltf.bufferViews;
  const bufferViewId = draco.bufferView;
  const bufferView = bufferViews[bufferViewId];
  const compressedAttributes = draco.attributes;

  // Skip de-quantization transform if present for floating point attributes.
  // They will stay quantized in memory and be dequantized in the shader.
  /** @type {string[]} */
  const attributesToSkipTransform = [];

  for (const attribute in primitive.attributes) {
    if (primitive.attributes.hasOwnProperty(attribute)) {
      const dracoAttributeType = getDracoAttributeType(attribute);
      if (defined(dracoAttributeType)) {
        const accessor = gltf.accessors[primitive.attributes[attribute]];
        if (accessor.componentType === ComponentDatatype.FLOAT) {
          if (!attributesToSkipTransform.includes(dracoAttributeType)) {
            attributesToSkipTransform.push(dracoAttributeType);
          }
        }
      }
    }
  }

  return {
    // Need to make a copy of the typed array otherwise the underlying
    // ArrayBuffer may be accessed on both the worker and the main thread. This
    // leads to errors such as "ArrayBuffer at index 0 is already detached".
    // PERFORMANCE_IDEA: Look into SharedArrayBuffer to get around this.
    array: new Uint8Array(bufferViewTypedArray),
    bufferView: bufferView,
    compressedAttributes: compressedAttributes,
    dequantizeInShader: true,
    attributesToSkipTransform: attributesToSkipTransform,
  };
}

const SemanticToDracoAttributeType = {
  [VertexAttributeSemantic.POSITION]: "POSITION",
  [VertexAttributeSemantic.NORMAL]: "NORMAL",
  [VertexAttributeSemantic.COLOR]: "COLOR",
  [VertexAttributeSemantic.TEXCOORD]: "TEX_COORD",
};

/**
 * @param {string} attribute The glTF attribute semantic, e.g. <code>TEXCOORD_0</code>.
 * @returns {string|undefined} The Draco attribute type, or <code>undefined</code> if Draco doesn't define one for the attribute.
 * @private
 */
function getDracoAttributeType(attribute) {
  for (const semantic in SemanticToDracoAttributeType) {
    if (SemanticToDracoAttributeType.hasOwnProperty(semantic)) {
      if (attribute.startsWith(semantic)) {
        return SemanticToDracoAttributeType[semantic];
      }
    }
  }

  return undefined;
}

export default GltfDracoLoader;
