// @ts-check

import {
  Check,
  Frozen,
  Math as CesiumMath,
  RuntimeError,
  defined,
} from "@cesium/core";
import ResourceLoader from "./ResourceLoader.js";
import ResourceLoaderState from "./ResourceLoaderState.js";
import { loadSpz } from "@spz-loader/core";

/** @import { TypedArray } from "@cesium/core"; */
/** @import { Gltf2, KHR_gaussian_splatting_compression_spz_2 } from "@cesium/gltf"; */
/** @import { GaussianCloud } from "@spz-loader/core"; */
/** @import Resource from "../Core/Resource.js"; */
/** @import ResourceCache from "./ResourceCache.js"; */

// Cumulative number of SH coefficient floats per splat per channel for each
// degree. Degree 0 has no extra SH data (base color is stored separately in
// the "colors" attribute). Degrees 1-3 follow the standard SH basis count:
// l=1 adds 3 bands × 3 channels = 9; l=2 adds 5 × 3 = 15 (total 24);
// l=3 adds 7 × 3 = 21 (total 45).
const SH_FLOATS_PER_SPLAT_BY_DEGREE = [0, 9, 24, 45];

// Non-SH attribute floats per splat: position(3) + scale(3) + rotation(4)
// + opacity(1) + color(3) = 14.
const BASE_FLOATS_PER_SPLAT = 14;

// The spz-loader WASM module is compiled with a signed 32-bit address space,
// giving a hard ceiling of 2 GB. An additional factor of ~2× is required
// because spz-loader copies every decoded C++ vector into a JavaScript
// TypedArray. 1.6 GB is used as a conservative pre-flight threshold.
const WASM_MEMORY_LIMIT_BYTES = 1.6 * 1024 * 1024 * 1024;

// glTF attribute semantics whose values are produced by SPZ decompression.
// This must stay in sync with getVertexAttribute below. Opacity is not listed
// separately: it is carried in COLOR_0's alpha channel. Spherical harmonics
// attributes use the SH_DEGREE_* naming and are matched in isSpzSemantic below.
const spzProvidedSemantics = new Set([
  "POSITION",
  "KHR_gaussian_splatting:SCALE",
  "_SCALE",
  "KHR_gaussian_splatting:ROTATION",
  "_ROTATION",
  "COLOR_0",
]);

/**
 * Returns whether the given glTF attribute semantic is one whose values are
 * provided by SPZ decompression. This is the single source of truth for the
 * SPZ-provided semantic set: {@link GltfLoader} uses it to choose which
 * attributes to load from SPZ, and {@link GltfSpzLoader} uses it to choose
 * which attributes to convert.
 *
 * @param {string} gltfSemantic The glTF attribute semantic, e.g. "POSITION".
 * @returns {boolean} <code>true</code> if SPZ decoding provides this semantic.
 * @private
 */
function isSpzSemantic(gltfSemantic) {
  if (!defined(gltfSemantic)) {
    return false;
  }
  return (
    spzProvidedSemantics.has(gltfSemantic) ||
    gltfSemantic.includes("SH_DEGREE_")
  );
}

/**
 * Derives the point count and maximum spherical harmonics degree for an SPZ
 * primitive from the glTF JSON, without touching the compressed binary data.
 * <p>
 * The SPZ payload is gzip-compressed and therefore cannot be inspected
 * directly. Instead, <code>numPoints</code> is read from the POSITION
 * accessor's <code>count</code> field and <code>shDegree</code> is inferred
 * from the highest-numbered <code>SH_DEGREE_n</code> attribute present in
 * the primitive. Returns <code>undefined</code> if the required information
 * is unavailable.
 * </p>
 * @param {Gltf2} gltf The glTF JSON object.
 * @param {Gltf2.Mesh.Primitive} primitive The glTF primitive object.
 * @returns {{ numPoints: number, shDegree: number }|undefined}
 * @private
 */
function getSpzInfoFromGltf(gltf, primitive) {
  const attributes = primitive?.attributes;
  if (!defined(attributes)) {
    return undefined;
  }

  const positionAccessorId = attributes["POSITION"];
  if (!defined(positionAccessorId)) {
    return undefined;
  }
  const accessor = gltf?.accessors?.[positionAccessorId];
  if (!defined(accessor) || accessor.count <= 0) {
    return undefined;
  }

  let shDegree = 0;
  for (const semantic in attributes) {
    if (Object.prototype.hasOwnProperty.call(attributes, semantic)) {
      const match = /SH_DEGREE_(\d+)_COEF_/.exec(semantic);
      if (match) {
        shDegree = Math.max(shDegree, parseInt(match[1], 10));
      }
    }
  }

  return { numPoints: accessor.count, shDegree };
}

/**
 * Estimates the peak memory consumption (in bytes) of decoding an SPZ file
 * with the given parameters. The estimate accounts for both the WASM heap
 * allocations and the JavaScript TypedArray copies produced by spz-loader.
 * @param {number} numPoints Number of Gaussian splats.
 * @param {number} shDegree Spherical harmonics degree (0–3).
 * @returns {number} Estimated byte count.
 * @private
 */
function estimateSpzMemoryBytes(numPoints, shDegree) {
  const floatsPerPoint =
    BASE_FLOATS_PER_SPLAT + (SH_FLOATS_PER_SPLAT_BY_DEGREE[shDegree] ?? 0);
  // ×2 accounts for WASM heap + JS TypedArray mirror.
  return numPoints * floatsPerPoint * Float32Array.BYTES_PER_ELEMENT * 2;
}

/**
 * Load a SPZ buffer from a glTF.
 * <p>
 * Implements the {@link ResourceLoader} interface.
 * </p>
 *
 * @private
 */
class GltfSpzLoader extends ResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {ResourceCache} options.resourceCache The {@link ResourceCache} (to avoid circular dependencies).
   * @param {Gltf2} options.gltf The glTF JSON.
   * @param {Gltf2.Mesh.Primitive} options.primitive The primitive containing the SPZ extension.
   * @param {KHR_gaussian_splatting_compression_spz_2.Mesh.Primitive} options.spz The SPZ extension object.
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
    const spz = options.spz;
    const gltfResource = options.gltfResource;
    const baseResource = options.baseResource;
    const cacheKey = options.cacheKey;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.func("options.resourceCache", resourceCache);
    Check.typeOf.object("options.gltf", gltf);
    Check.typeOf.object("options.primitive", primitive);
    Check.typeOf.object("options.spz", spz);
    Check.typeOf.object("options.gltfResource", gltfResource);
    Check.typeOf.object("options.baseResource", baseResource);
    //>>includeEnd('debug');

    this._resourceCache = resourceCache;
    this._gltfResource = gltfResource;
    this._baseResource = baseResource;
    this._gltf = gltf;
    this._primitive = primitive;
    this._spz = spz;
    this._cacheKey = cacheKey;
    this._bufferViewLoader = undefined;
    this._vertexAttributes = undefined;
    this._state = ResourceLoaderState.UNLOADED;
    this._promise = undefined;
  }

  /**
   * The cache key of the resource.
   * @type {string}
   * @readonly
   * @ignore
   */
  get cacheKey() {
    return this._cacheKey;
  }

  /**
   * The decoded vertex attributes, by glTF attribute semantic.
   * @type {Object<string, TypedArray>}
   * @readonly
   * @ignore
   */
  get vertexAttributes() {
    return this._vertexAttributes;
  }

  /**
   * Loads and decodes the SPZ resource.
   * @returns {Promise<GltfSpzLoader>} A promise which resolves to the loader when the SPZ data is decoded.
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
   * Unloads the SPZ resource and frees associated resources.
   * @ignore
   */
  unload() {
    if (defined(this._bufferViewLoader)) {
      this._resourceCache.unload(this._bufferViewLoader);
    }

    this._bufferViewLoader = undefined;
    this._vertexAttributes = undefined;
    this._gltf = undefined;
    this._primitive = undefined;
  }
}

/**
 * @param {GltfSpzLoader} loader The loader.
 * @returns {Promise<GltfSpzLoader>} A promise which resolves to the loader when the SPZ data is decoded.
 * @private
 */
async function loadResources(loader) {
  const resourceCache = loader._resourceCache;
  try {
    const bufferViewLoader = resourceCache.getBufferViewLoader({
      gltf: loader._gltf,
      bufferViewId: loader._spz.bufferView,
      gltfResource: loader._gltfResource,
      baseResource: loader._baseResource,
    });
    loader._bufferViewLoader = bufferViewLoader;
    await bufferViewLoader.load();

    if (loader.isDestroyed()) {
      return;
    }

    checkSpzSize(loader);

    const gaussianCloud = await loadSpz(bufferViewLoader.typedArray, {
      unpackOptions: { coordinateSystem: "UNSPECIFIED" },
    });

    if (loader.isDestroyed()) {
      return;
    }

    const vertexAttributes = getVertexAttributes(
      loader._primitive,
      gaussianCloud,
    );

    loader.unload();

    loader._vertexAttributes = vertexAttributes;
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
 * @param {GltfSpzLoader} spzLoader The loader.
 * @param {Error} error The error that caused the failure.
 * @private
 */
function handleError(spzLoader, error) {
  spzLoader.unload();
  spzLoader._state = ResourceLoaderState.FAILED;
  const errorMessage = "Failed to load SPZ";
  throw spzLoader.getError(errorMessage, error);
}

/**
 * @param {Gltf2.Mesh.Primitive} primitive The primitive containing the SPZ extension.
 * @param {GaussianCloud} gaussianCloud The decoded SPZ data.
 * @returns {Object<string, TypedArray>} The values of each attribute that SPZ decoding provides, by glTF attribute semantic.
 * @private
 */
function getVertexAttributes(primitive, gaussianCloud) {
  return Object.fromEntries(
    Object.keys(primitive.attributes)
      .filter(isSpzSemantic)
      .map((semantic) => [
        semantic,
        getVertexAttribute(semantic, gaussianCloud),
      ]),
  );
}

/**
 * @param {string} attribute A spherical harmonics attribute semantic.
 * @returns {string} The semantic's prefix, up to and including <code>SH_DEGREE_</code>.
 * @private
 */
function getShAttributePrefix(attribute) {
  const prefix = attribute.startsWith("KHR_gaussian_splatting:")
    ? "KHR_gaussian_splatting:"
    : "_";
  return `${prefix}SH_DEGREE_`;
}

/**
 * @param {string} attribute A spherical harmonics attribute semantic, e.g. <code>KHR_gaussian_splatting:SH_DEGREE_1_COEF_0</code>.
 * @returns {{l: number, n: number}} The degree and coefficient index.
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
 * @param {string} semantic A glTF attribute semantic that SPZ decoding provides.
 * @param {GaussianCloud} gaussianCloud The decoded SPZ data.
 * @returns {TypedArray} The attribute's values.
 * @private
 */
function getVertexAttribute(semantic, gaussianCloud) {
  if (semantic === "POSITION") {
    return gaussianCloud.positions;
  }

  if (semantic === "KHR_gaussian_splatting:SCALE" || semantic === "_SCALE") {
    return gaussianCloud.scales;
  }

  if (
    semantic === "KHR_gaussian_splatting:ROTATION" ||
    semantic === "_ROTATION"
  ) {
    return gaussianCloud.rotations;
  }

  if (semantic === "COLOR_0") {
    const colors = gaussianCloud.colors;
    const alphas = gaussianCloud.alphas;
    const typedArray = new Uint8Array((colors.length / 3) * 4);
    for (let i = 0; i < colors.length / 3; i++) {
      typedArray[i * 4] = CesiumMath.clamp(colors[i * 3] * 255.0, 0.0, 255.0);
      typedArray[i * 4 + 1] = CesiumMath.clamp(
        colors[i * 3 + 1] * 255.0,
        0.0,
        255.0,
      );
      typedArray[i * 4 + 2] = CesiumMath.clamp(
        colors[i * 3 + 2] * 255.0,
        0.0,
        255.0,
      );
      typedArray[i * 4 + 3] = CesiumMath.clamp(alphas[i] * 255.0, 0.0, 255.0);
    }
    return typedArray;
  }

  const { l, n } = extractSHDegreeAndCoef(semantic);
  const sphericalHarmonicDegree = gaussianCloud.shDegree;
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
  const count = gaussianCloud.numPoints;
  const sh = gaussianCloud.sh;
  const typedArray = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const idx = i * stride + base[l - 1] + n * 3;
    typedArray[i * 3] = sh[idx];
    typedArray[i * 3 + 1] = sh[idx + 1];
    typedArray[i * 3 + 2] = sh[idx + 2];
  }
  return typedArray;
}

/**
 * Rejects oversized SPZ payloads before invoking the WASM decoder.
 * The spz-loader WASM module has a hard 2 GB memory ceiling; exceeding
 * it causes an unrecoverable Aborted() call with no useful diagnostic.
 * See: https://github.com/CesiumGS/cesium/issues/13283
 * <p>
 * The SPZ binary is gzip-compressed, so its header cannot be read
 * directly. Point count and SH degree are therefore derived from the
 * glTF JSON.
 * </p>
 *
 * @param {GltfSpzLoader} loader The loader.
 * @private
 */
function checkSpzSize(loader) {
  const spzInfo = getSpzInfoFromGltf(loader._gltf, loader._primitive);
  if (!defined(spzInfo)) {
    return;
  }

  const estimatedBytes = estimateSpzMemoryBytes(
    spzInfo.numPoints,
    spzInfo.shDegree,
  );
  if (estimatedBytes > WASM_MEMORY_LIMIT_BYTES) {
    const estimatedMB = Math.round(estimatedBytes / (1024 * 1024));
    throw new RuntimeError(
      `SPZ data too large to decode: ${spzInfo.numPoints.toLocaleString()} splats ` +
        `with spherical harmonics degree ${spzInfo.shDegree} would require ` +
        `approximately ${estimatedMB} MB, which exceeds the WASM memory limit. ` +
        `Consider using a lower spherical harmonics degree or splitting the ` +
        `dataset into smaller tiles.`,
    );
  }
}

export { estimateSpzMemoryBytes, getSpzInfoFromGltf, isSpzSemantic };
export default GltfSpzLoader;
