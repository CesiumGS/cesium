import {
  AttributeType,
  Cartesian2,
  Cartesian3,
  Cartesian4,
  Check,
  ComponentDatatype,
  Frozen,
  InterpolationType,
  Matrix4,
  PrimitiveType,
  Quaternion,
  RuntimeError,
  defined,
  oneTimeWarning,
} from "@cesium/core";
import { getAccessorByteStride } from "@cesium/gltf";
import ArticulationStageType from "../Core/ArticulationStageType.js";
import Credit from "../Core/Credit.js";
import TextureMagnificationFilter from "../Renderer/TextureMagnificationFilter.js";
import TextureMinificationFilter from "../Renderer/TextureMinificationFilter.js";
import GltfStructuralMetadataLoader from "./GltfStructuralMetadataLoader.js";
import createTextureForPropertyTable from "./createTextureForPropertyTable.js";
import { isSpzSemantic } from "./GltfSpzLoader.js";
import { getPackedTypedArray } from "./GltfVertexDataLoader.js";
import Axis from "./Axis.js";
import GltfLoaderUtil from "./GltfLoaderUtil.js";
import hasExtension from "./hasExtension.js";
import InstanceAttributeSemantic from "./InstanceAttributeSemantic.js";
import ModelComponents from "./ModelComponents.js";
import PrimitiveLoadPlan from "./PrimitiveLoadPlan.js";
import ResourceCache from "./ResourceCache.js";
import ResourceLoader from "./ResourceLoader.js";
import VertexAttributeSemantic from "./VertexAttributeSemantic.js";
import GltfGpmLoader from "./Model/Extensions/Gpm/GltfGpmLoader.js";
import GltfMeshPrimitiveGpmLoader from "./Model/Extensions/Gpm/GltfMeshPrimitiveGpmLoader.js";
import getMeshPrimitives from "./getMeshPrimitives.js";

const {
  Attribute,
  Indices,
  FeatureIdAttribute,
  FeatureIdTexture,
  FeatureIdImplicitRange,
  MorphTarget,
  Primitive,
  Instances,
  Skin,
  Node,
  AnimatedPropertyType,
  AnimationSampler,
  AnimationTarget,
  AnimationChannel,
  Animation,
  ArticulationStage,
  Articulation,
  Asset,
  Scene,
  Components,
  MetallicRoughness,
  SpecularGlossiness,
  Specular,
  Anisotropy,
  Clearcoat,
  PlanarFill,
  LineStyle,
  Material,
  Vector,
  Polygon,
} = ModelComponents;

/**
 * States of the glTF loading process. These states also apply to
 * asynchronous texture loading unless otherwise noted
 *
 * @enum {number}
 *
 * @private
 */
const GltfLoaderState = {
  /**
   * The initial state of the glTF loader before load() is called.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  NOT_LOADED: 0,
  /**
   * The state of the loader while loading the glTF JSON, parsing it, and
   * loading the values that the component tree needs.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  LOADING: 1,
  /**
   * The state of the loader once the component tree is loaded but before
   * process() is called.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  LOADED: 2,
  /**
   * The state of the loader while creating GPU resources, and loading the
   * typed arrays needed for rendering.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  PROCESSING: 3,
  /**
   * For some features like handling CESIUM_primitive_outlines, the geometry
   * is modified while it loads. The post-processing state creates the buffers
   * of the modified geometry (if needed).
   * <p>
   * This state is not used for asynchronous texture loading.
   * </p>
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  POST_PROCESSING: 4,
  /**
   * Once the processing/post-processing states are finished, the loader
   * enters the processed state (sometimes from a promise chain). The next
   * call to process() will advance to the ready state.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  PROCESSED: 5,
  /**
   * When the loader reaches the ready state, the loaders' promise will be
   * resolved.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  READY: 6,
  /**
   * If an error occurs at any point, the loader switches to the failed state.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  FAILED: 7,
  /**
   * If unload() is called, the loader switches to the unloaded state.
   *
   * @type {number}
   * @constant
   *
   * @private
   */
  UNLOADED: 8,
};

/**
 * Loads a glTF model.
 * <p>
 * Implements the {@link ResourceLoader} interface.
 * </p>
 *
 * @private
 */
class GltfLoader extends ResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {Resource} options.gltfResource The {@link Resource} containing the glTF. This is often the path of the .gltf or .glb file, but may also be the path of the .b3dm, .i3dm, or .cmpt file containing the embedded glb. .cmpt resources should have a URI fragment indicating the index of the inner content to which the glb belongs in order to individually identify the glb in the cache, e.g. http://example.com/tile.cmpt#index=2.
   * @param {Resource} [options.baseResource] The {@link Resource} that paths in the glTF JSON are relative to.
   * @param {Uint8Array} [options.typedArray] The typed array containing the glTF contents, e.g. from a .b3dm, .i3dm, or .cmpt file.
   * @param {object} [options.gltfJson] A parsed glTF JSON file instead of passing it in as a typed array.
   * @param {boolean} [options.releaseGltfJson=false] When true, the glTF JSON is released once the glTF is loaded. This is especially useful for cases like 3D Tiles, where each .gltf model is unique and caching the glTF JSON is not effective.
   * @param {boolean} [options.asynchronous=true] Determines if WebGL resource creation will be spread out over several frames or block until all WebGL resources are created.
   * @param {boolean} [options.incrementallyLoadTextures=true] Determine if textures may continue to stream in after the glTF is loaded.
   * @param {Axis} [options.upAxis=Axis.Y] The up-axis of the glTF model.
   * @param {Axis} [options.forwardAxis=Axis.Z] The forward-axis of the glTF model.
   * @param {boolean} [options.loadAttributesAsTypedArray=false] Load all attributes and indices as typed arrays instead of GPU buffers. If the attributes are interleaved in the glTF they will be de-interleaved in the typed array.
   * @param {boolean} [options.loadAttributesFor2D=false] If <code>true</code>, load the positions buffer and any instanced attribute buffers as typed arrays for accurately projecting models to 2D.
   * @param {boolean} [options.enablePick=false]  If <code>true</code>, load the positions buffer, any instanced attribute buffers, and index buffer as typed arrays for CPU-enabled picking in WebGL1.
   * @param {boolean} [options.loadIndicesForWireframe=false] If <code>true</code>, load the index buffer as both a buffer and typed array. The latter is useful for creating wireframe indices in WebGL1.
   * @param {boolean} [options.loadPrimitiveOutline=true] If <code>true</code>, load outlines from the {@link https://github.com/KhronosGroup/glTF/tree/master/extensions/2.0/Vendor/CESIUM_primitive_outline|CESIUM_primitive_outline} extension. This can be set false to avoid post-processing geometry at load time.
   * @param {boolean} [options.loadForClassification=false] If <code>true</code> and if the model has feature IDs, load the feature IDs and indices as typed arrays. This is useful for batching features for classification.
   * @param {boolean} [options.renameBatchIdSemantic=false] If <code>true</code>, rename _BATCHID or BATCHID to _FEATURE_ID_0. This is used for .b3dm models
   */
  constructor(options) {
    super();

    options = options ?? Frozen.EMPTY_OBJECT;
    const {
      gltfResource,
      typedArray,
      releaseGltfJson = false,
      asynchronous = true,
      incrementallyLoadTextures = true,
      upAxis = Axis.Y,
      forwardAxis = Axis.Z,
      loadAttributesAsTypedArray = false,
      loadAttributesFor2D = false,
      enablePick = false,
      loadIndicesForWireframe = false,
      loadPrimitiveOutline = true,
      loadForClassification = false,
      renameBatchIdSemantic = false,
    } = options;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options.gltfResource", gltfResource);
    //>>includeEnd('debug');

    const { baseResource = gltfResource.clone() } = options;

    this._gltfJson = options.gltfJson;
    this._gltfResource = gltfResource;
    this._baseResource = baseResource;
    this._typedArray = typedArray;
    this._releaseGltfJson = releaseGltfJson;
    this._asynchronous = asynchronous;
    this._incrementallyLoadTextures = incrementallyLoadTextures;
    this._upAxis = upAxis;
    this._forwardAxis = forwardAxis;
    this._loadAttributesAsTypedArray = loadAttributesAsTypedArray;
    this._loadAttributesFor2D = loadAttributesFor2D;
    this._enablePick = enablePick;
    this._loadIndicesForWireframe = loadIndicesForWireframe;
    this._loadPrimitiveOutline = loadPrimitiveOutline;
    this._loadForClassification = loadForClassification;
    this._renameBatchIdSemantic = renameBatchIdSemantic;

    // When loading EXT_feature_metadata, the feature tables and textures
    // are now stored as arrays like the newer EXT_structural_metadata extension.
    // This requires sorting the dictionary keys for a consistent ordering.
    this._sortedPropertyTableIds = undefined;
    this._sortedFeatureTextureIds = undefined;

    this._gltfJsonLoader = undefined;
    this._state = GltfLoaderState.NOT_LOADED;
    this._textureState = GltfLoaderState.NOT_LOADED;
    this._promise = undefined;
    this._processError = undefined;
    this._textureErrors = [];

    // Information about whether to load primitives as typed arrays or buffers,
    // and whether post-processing is needed after loading (e.g. for
    // generating outlines), by primitive
    this._primitiveLoadPlans = new Map();

    // Promises of the values that load() or process() waits for
    this._loaderPromises = [];
    this._textureLoaders = [];
    this._textureCallbacks = [];
    this._failedTextureLoaders = new Set();
    this._bufferViewLoaders = [];
    this._dataLoaders = [];
    this._imageLoaders = [];
    this._geometryLoaders = [];
    this._geometryCallbacks = [];
    this._structuralMetadataLoader = undefined;
    this._meshPrimitiveGpmLoader = undefined;
    // The texture readers of the model's property textures, with their texture loaders
    this._metadataTextures = [];
    this._loadResourcesPromise = undefined;
    this._resourcesLoaded = false;
    this._texturesLoaded = false;

    // In some cases where geometry post-processing is needed (like generating
    // outlines) new attributes are added that may have GPU resources attached.
    // The GltfLoader will own the resources and store them here.
    this._postProcessBuffers = [];

    // Loaded results
    this._components = undefined;
  }

  /**
   * The cache key of the resource.
   *
   *
   * @type {string}
   * @readonly
   * @private
   */
  get cacheKey() {
    return undefined;
  }

  /**
   * The loaded components.
   *
   *
   * @type {ModelComponents.Components}
   * @readonly
   * @private
   */
  get components() {
    return this._components;
  }

  /**
   * The loaded glTF json.
   *
   *
   * @type {object}
   * @readonly
   * @private
   */
  get gltfJson() {
    if (defined(this._gltfJsonLoader)) {
      return this._gltfJsonLoader.gltf;
    }
    return this._gltfJson;
  }

  /**
   * Returns true if textures are loaded separately from the other glTF resources.
   *
   *
   * @type {boolean}
   * @readonly
   * @private
   */
  get incrementallyLoadTextures() {
    return this._incrementallyLoadTextures;
  }

  /**
   * true if textures are loaded, useful when incrementallyLoadTextures is true
   *
   *
   * @type {boolean}
   * @readonly
   * @private
   */
  get texturesLoaded() {
    return this._texturesLoaded;
  }

  /**
   * Loads the component tree: parses the glTF, and loads the values that the
   * tree needs, such as metadata and animations. The values of vertex
   * attributes and indices, and the images of textures, stay in their loaders.
   * @returns {Promise.<GltfLoader>} A promise which resolves to the loader when the component tree is loaded.
   * @exception {RuntimeError} Unsupported glTF version
   * @exception {RuntimeError} Unsupported glTF Extension
   * @private
   */
  async load() {
    if (defined(this._promise)) {
      return this._promise;
    }

    this._promise = loadComponents(this);
    return this._promise;
  }

  /**
   * Process loaders other than textures
   * @private
   */
  _process(frameState) {
    if (this._state === GltfLoaderState.READY) {
      return true;
    }

    if (this._state === GltfLoaderState.PROCESSING) {
      processLoaders(this, frameState);
    }

    if (
      this._resourcesLoaded &&
      this._state === GltfLoaderState.POST_PROCESSING
    ) {
      generateBuffers(this, frameState.context);
      this._state = GltfLoaderState.PROCESSED;
    }

    if (this._resourcesLoaded && this._state === GltfLoaderState.PROCESSED) {
      // The data loaders can be unloaded once the buffers and typed arrays
      // are created.
      unloadDataLoaders(this);

      this._state = GltfLoaderState.READY;
      return true;
    }

    return false;
  }

  /**
   * Process textures other than textures
   * @private
   */
  _processTextures(frameState) {
    if (this._textureState === GltfLoaderState.READY) {
      return true;
    }

    if (this._textureState !== GltfLoaderState.PROCESSING) {
      return false;
    }

    let ready = true;
    const textureLoaders = this._textureLoaders;
    const failedTextureLoaders = this._failedTextureLoaders;
    for (let i = 0; i < textureLoaders.length; ++i) {
      const textureLoader = textureLoaders[i];
      if (failedTextureLoaders.has(textureLoader)) {
        continue;
      }

      let textureReady;
      try {
        textureReady = textureLoader.process(frameState);
      } catch (error) {
        if (!this._incrementallyLoadTextures) {
          throw error;
        }

        // Save the error so it can be thrown on the next process call, which
        // continues loading the rest of the model
        failedTextureLoaders.add(textureLoader);
        this._textureErrors.push(error);
        continue;
      }

      if (textureReady && defined(this._textureCallbacks[i])) {
        this._textureCallbacks[i]();
        this._textureCallbacks[i] = undefined;
      }

      ready = ready && textureReady;
    }

    if (!ready) {
      return false;
    }

    if (failedTextureLoaders.size > 0) {
      this._textureState = GltfLoaderState.FAILED;
      return false;
    }

    this._textureState = GltfLoaderState.READY;
    this._texturesLoaded = true;
    return true;
  }

  /**
   * Processes the resource until it becomes ready.
   *
   * @param {FrameState} frameState The frame state.
   * @private
   */
  process(frameState) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("frameState", frameState);
    //>>includeEnd('debug');

    if (
      this._state === GltfLoaderState.LOADED &&
      !defined(this._loadResourcesPromise)
    ) {
      this._loadResourcesPromise = loadResources(this, frameState)
        .then(() => {
          this._resourcesLoaded = true;
        })
        .catch((error) => {
          this._processError = error;
        });
    }

    if (defined(this._processError)) {
      this._state = GltfLoaderState.FAILED;
      const error = this._processError;
      this._processError = undefined;
      handleError(this, error);
    }

    if (this._textureErrors.length > 0) {
      // There shouldn't be the need to completely unload in this case. Just throw the error.
      const error = getTextureError(this, this._textureErrors);
      this._textureErrors.length = 0;
      throw error;
    }

    if (this._state === GltfLoaderState.FAILED) {
      return false;
    }

    let ready = false;
    try {
      ready = this._process(frameState);
    } catch (error) {
      this._state = GltfLoaderState.FAILED;
      handleError(this, error);
    }

    // Since textures can be loaded independently, they are processed in their own function
    let texturesReady = false;
    try {
      texturesReady = this._processTextures(frameState);
    } catch (error) {
      this._textureState = GltfLoaderState.FAILED;
      handleError(this, error);
    }

    if (this._incrementallyLoadTextures) {
      return ready;
    }

    return ready && texturesReady;
  }

  /**
   * Returns whether the resource has been unloaded.
   * @private
   */
  isUnloaded() {
    return this._state === GltfLoaderState.UNLOADED;
  }

  /**
   * Unloads the resource.
   * @private
   */
  unload() {
    if (defined(this._gltfJsonLoader) && !this._gltfJsonLoader.isDestroyed()) {
      ResourceCache.unload(this._gltfJsonLoader);
    }
    this._gltfJsonLoader = undefined;

    unloadTextures(this);
    unloadImageLoaders(this);
    unloadBufferViewLoaders(this);
    unloadDataLoaders(this);
    unloadGeometry(this);
    unloadGeneratedAttributes(this);
    unloadMetadataTextures(this);
    unloadStructuralMetadata(this);
    unloadMeshPrimitiveGpm(this);

    this._components = undefined;
    this._typedArray = undefined;
    this._state = GltfLoaderState.UNLOADED;
  }
}

/**
 * Loads the glTF JSON, parses it into the component tree, and waits for the
 * values that the tree needs.
 *
 * @param {GltfLoader} loader
 * @returns {Promise<GltfLoader|undefined>} A promise that resolves to the loader, or to <code>undefined</code> if it was unloaded or destroyed first.
 * @private
 */
async function loadComponents(loader) {
  loader._state = GltfLoaderState.LOADING;
  loader._textureState = GltfLoaderState.LOADING;

  try {
    const gltfJsonLoader = ResourceCache.getGltfJsonLoader({
      gltfResource: loader._gltfResource,
      baseResource: loader._baseResource,
      typedArray: loader._typedArray,
      gltfJson: loader._gltfJson,
    });
    loader._gltfJsonLoader = gltfJsonLoader;
    await gltfJsonLoader.load();

    if (
      loader.isDestroyed() ||
      loader.isUnloaded() ||
      gltfJsonLoader.isDestroyed()
    ) {
      return;
    }

    parse(loader);
    await Promise.all(loader._loaderPromises);

    if (loader.isDestroyed() || loader.isUnloaded()) {
      return;
    }

    loader._components.structuralMetadata =
      getMetadataLoader(loader)?.structuralMetadata;

    for (const loadPlan of loader._primitiveLoadPlans.values()) {
      loadPlan.generateOutlines();
    }

    // The buffer views can be unloaded once the accessor values are copied.
    unloadBufferViewLoaders(loader);

    // Similarly, if the glTF was loaded from a typed array, release the memory
    loader._typedArray = undefined;

    loader._state = GltfLoaderState.LOADED;
    loader._textureState = GltfLoaderState.LOADED;

    return loader;
  } catch (error) {
    if (loader.isDestroyed()) {
      return;
    }

    loader._state = GltfLoaderState.FAILED;
    loader._textureState = GltfLoaderState.FAILED;
    handleError(loader, error);
  }
}

/**
 * Creates the loaders of the component tree's GPU resources, and loads the
 * typed arrays that are needed for rendering.
 * <p>
 * Loaders that create GPU resources need to be processed every frame until they become
 * ready since the JobScheduler is not able to execute all jobs in a single
 * frame. Any promise failures are collected, and will be handled synchronously in process().
 * Also note that it's fine to call process before a loader is ready to process or
 * after it has failed; nothing will happen.
 * </p>
 *
 * @param {GltfLoader} loader
 * @param {FrameState} frameState
 * @returns {Promise} A promise that resolves when the typed arrays are loaded.
 * @private
 */
async function loadResources(loader, frameState) {
  createGpuResources(loader, frameState);

  // All resource loaders have been created, so we can begin processing
  loader._state = GltfLoaderState.PROCESSING;
  loader._textureState = GltfLoaderState.PROCESSING;

  if (defined(loader._gltfJsonLoader) && loader._releaseGltfJson) {
    // Check that the glTF JSON loader is still defined before trying to unload it.
    // It can be unloaded if the glTF loader is destroyed.
    ResourceCache.unload(loader._gltfJsonLoader);
    loader._gltfJsonLoader = undefined;
  }

  return Promise.all(loader._loaderPromises);
}

function handleError(gltfLoader, error) {
  gltfLoader.unload();
  const errorMessage = "Failed to load glTF";
  throw gltfLoader.getError(errorMessage, error);
}

/**
 * Gets one error that reports every texture that failed to load.
 *
 * @param {GltfLoader} gltfLoader The loader.
 * @param {RuntimeError[]} textureErrors The error of each texture.
 * @returns {RuntimeError} An error named <code>TextureError</code>.
 * @private
 */
function getTextureError(gltfLoader, textureErrors) {
  let error;
  if (textureErrors.length === 1) {
    error = gltfLoader.getError(
      "Failed to load glTF texture",
      textureErrors[0],
    );
  } else {
    const messages = [`Failed to load ${textureErrors.length} glTF textures`];
    for (const textureError of textureErrors) {
      messages.push(textureError.message);
    }
    error = new RuntimeError(messages.join("\n"));
  }

  error.name = "TextureError";
  return error;
}

/**
 * Whether an attribute or indices need a GPU buffer, a typed array, or both.
 *
 * @typedef {object} GpuResourceUsage
 * @property {boolean} loadBuffer Whether a GPU buffer is needed.
 * @property {boolean} loadTypedArray Whether a tightly packed typed array is needed.
 * @private
 */

/**
 * Creates the loaders of the buffers and textures that the component tree
 * needs, and loads the typed arrays that it needs.
 *
 * @param {GltfLoader} loader
 * @param {FrameState} frameState
 * @private
 */
function createGpuResources(loader, frameState) {
  for (const node of loader._components.nodes) {
    const { instances, primitives } = node;
    const hasInstances = defined(instances);
    if (hasInstances) {
      createInstanceAttributes(loader, instances, frameState);
    }

    for (const primitive of primitives) {
      createPrimitiveGeometry(loader, primitive, hasInstances, frameState);
      createPrimitiveTextureLoaders(loader, primitive, frameState);
    }
  }

  // The texture loaders hold their own references to the image loaders
  unloadImageLoaders(loader);

  const { structuralMetadata } = loader._components;
  if (defined(structuralMetadata)) {
    createMetadataTextures(loader, structuralMetadata, frameState);
  }
}

function createInstanceAttributes(loader, instances, frameState) {
  const { attributes } = instances;
  const hasRotation = attributes.some(
    (attribute) => attribute.semantic === InstanceAttributeSemantic.ROTATION,
  );

  for (const attribute of attributes) {
    const usage = getInstanceAttributeUsage(
      loader,
      attribute,
      hasRotation,
      frameState,
    );
    createAttributeResources(loader, attribute, usage, false, frameState);
  }
}

function createPrimitiveGeometry(loader, primitive, hasInstances, frameState) {
  const { attributes, morphTargets, indices } = primitive;
  const loadPlan = loader._primitiveLoadPlans.get(primitive);

  for (const attribute of attributes) {
    createVertexAttribute(
      loader,
      loadPlan,
      attribute,
      hasInstances,
      frameState,
    );
  }

  // Morph target positions are projected to 2D even if the node has instances
  for (const morphTarget of morphTargets) {
    for (const attribute of morphTarget.attributes) {
      createVertexAttribute(loader, loadPlan, attribute, false, frameState);
    }
  }

  if (!defined(indices)) {
    return;
  }

  const usage = getIndicesUsage(loader, loadPlan, frameState);
  if (loadPlan.needsOutlines) {
    // The buffer is created from the outlined indices, in generateBuffers()
    loadPlan.indicesPlan.loadBuffer = usage.loadBuffer;
    loadPlan.indicesPlan.loadTypedArray = usage.loadTypedArray;
  } else {
    createIndicesResources(loader, indices, usage, frameState);
  }
}

function createVertexAttribute(
  loader,
  loadPlan,
  attribute,
  hasInstances,
  frameState,
) {
  const usage = getVertexAttributeUsage(
    loader,
    loadPlan,
    attribute,
    hasInstances,
    frameState,
  );

  if (loadPlan.needsOutlines) {
    // The buffer is created from the outlined attribute, in generateBuffers()
    const attributePlan = loadPlan.attributePlans.find(
      (plan) => plan.attribute === attribute,
    );
    attributePlan.loadBuffer = usage.loadBuffer;
    attributePlan.loadTypedArray = usage.loadTypedArray;
    return;
  }

  const isSplatPosition =
    loadPlan.needsGaussianSplats &&
    attribute.semantic === VertexAttributeSemantic.POSITION;
  createAttributeResources(
    loader,
    attribute,
    usage,
    isSplatPosition,
    frameState,
  );
}

/**
 * Decides whether a vertex attribute needs a buffer, a typed array, or both.
 *
 * @param {GltfLoader} loader
 * @param {PrimitiveLoadPlan} loadPlan The load plan of the attribute's primitive
 * @param {ModelComponents.Attribute} attribute
 * @param {boolean} hasInstances
 * @param {FrameState} frameState
 * @returns {GpuResourceUsage}
 * @private
 */
function getVertexAttributeUsage(
  loader,
  loadPlan,
  attribute,
  hasInstances,
  frameState,
) {
  // Gaussian splats are sorted and packed on the CPU
  if (loader._loadAttributesAsTypedArray || loadPlan.needsGaussianSplats) {
    return { loadBuffer: false, loadTypedArray: true };
  }

  const isPositionAttribute =
    attribute.semantic === VertexAttributeSemantic.POSITION;
  const isFeatureIdAttribute =
    attribute.semantic === VertexAttributeSemantic.FEATURE_ID;

  const loadTypedArrayFor2D =
    isPositionAttribute &&
    !hasInstances &&
    loader._loadAttributesFor2D &&
    !frameState.scene3DOnly;
  const loadTypedArrayForPicking =
    isPositionAttribute && loader._enablePick && !frameState.context.webgl2;

  const loadTypedArrayForClassification =
    loader._loadForClassification && isFeatureIdAttribute;

  return {
    loadBuffer: true,
    loadTypedArray:
      loadTypedArrayFor2D ||
      loadTypedArrayForPicking ||
      loadTypedArrayForClassification,
  };
}

/**
 * Decides whether an instance attribute needs a buffer, a typed array, or both.
 *
 * @param {GltfLoader} loader
 * @param {ModelComponents.Attribute} attribute
 * @param {boolean} hasRotation Whether the instances have rotations
 * @param {FrameState} frameState
 * @returns {GpuResourceUsage}
 * @private
 */
function getInstanceAttributeUsage(loader, attribute, hasRotation, frameState) {
  const { semantic, min, max } = attribute;
  const isTransformAttribute =
    semantic === InstanceAttributeSemantic.TRANSLATION ||
    semantic === InstanceAttributeSemantic.ROTATION ||
    semantic === InstanceAttributeSemantic.SCALE;
  const isTranslationAttribute =
    semantic === InstanceAttributeSemantic.TRANSLATION;

  // Load the attributes as typed arrays only if:
  // - loadAttributesAsTypedArray is true
  // - the instances have rotations. This only applies to the transform attributes,
  //   since The instance matrices are computed on the CPU. This avoids the
  //   expensive quaternion -> rotation matrix conversion in the shader.
  // - GPU instancing is not supported.
  const loadAsTypedArrayOnly =
    loader._loadAttributesAsTypedArray ||
    (hasRotation && isTransformAttribute) ||
    !frameState.context.instancedArrays;
  const loadTypedArrayForPicking =
    loader._enablePick && !frameState.context.webgl2;

  // Load the translations as a typed array in addition to the buffer if
  // - the accessor does not have a min and max. The values will be used
  //   for computing an accurate bounding volume.
  // - the model will be projected to 2D.
  const hasMinMax = defined(min) && defined(max);
  const loadFor2D = loader._loadAttributesFor2D && !frameState.scene3DOnly;
  const loadTranslationAsTypedArray =
    isTranslationAttribute &&
    (!hasMinMax || loadFor2D || loadTypedArrayForPicking);

  return {
    loadBuffer: !loadAsTypedArrayOnly,
    loadTypedArray: loadAsTypedArrayOnly || loadTranslationAsTypedArray,
  };
}

/**
 * Decides whether the indices of a primitive need a buffer, a typed array, or both.
 *
 * @param {GltfLoader} loader
 * @param {PrimitiveLoadPlan} loadPlan The load plan of the primitive
 * @param {FrameState} frameState
 * @returns {GpuResourceUsage}
 * @private
 */
function getIndicesUsage(loader, loadPlan, frameState) {
  if (loader._loadAttributesAsTypedArray || loadPlan.needsGaussianSplats) {
    return { loadBuffer: false, loadTypedArray: true };
  }

  const { attributes, edgeVisibility } = loadPlan.primitive;

  // Load the index buffer as a typed array to generate wireframes or pick in WebGL1.
  const loadForCpuOperations =
    (loader._loadIndicesForWireframe || loader._enablePick) &&
    !frameState.context.webgl2;

  // Load the index buffer as a typed array to batch features together for classification.
  const hasFeatureIds = attributes.some(
    (attribute) => attribute.semantic === VertexAttributeSemantic.FEATURE_ID,
  );
  const loadForClassification = loader._loadForClassification && hasFeatureIds;

  return {
    loadBuffer: true,
    loadTypedArray:
      loadForCpuOperations || loadForClassification || defined(edgeVisibility),
  };
}

/**
 * Creates the buffer loader of an attribute, and loads its typed array, as needed.
 *
 * @param {GltfLoader} loader
 * @param {ModelComponents.Attribute} attribute
 * @param {GpuResourceUsage} usage
 * @param {boolean} isSplatPosition Whether the attribute has the positions of Gaussian splats
 * @param {FrameState} frameState
 * @private
 */
function createAttributeResources(
  loader,
  attribute,
  usage,
  isSplatPosition,
  frameState,
) {
  const { vertexDataLoader } = attribute;
  if (!defined(vertexDataLoader)) {
    // The attribute has a constant value
    return;
  }
  attribute.vertexDataLoader = undefined;

  const { loadBuffer, loadTypedArray } = usage;
  if (loadBuffer) {
    const vertexBufferLoader = getVertexBufferLoader(
      loader,
      vertexDataLoader,
      frameState,
    );

    const index = loader._geometryLoaders.length;
    loader._geometryLoaders.push(vertexBufferLoader);

    // This can only execute once vertexBufferLoader.process() has run and returns true
    // Save this finish callback by the loader index so it can be called
    // in process().
    loader._geometryCallbacks[index] = () => {
      attribute.buffer = vertexBufferLoader.buffer;
      if (defined(vertexBufferLoader.quantization)) {
        attribute.quantization = vertexBufferLoader.quantization;
      }
    };
  }

  if (loadTypedArray) {
    const promise = loadAttributeTypedArray(
      loader,
      attribute,
      vertexDataLoader,
      loadBuffer,
      isSplatPosition,
    );
    loader._loaderPromises.push(promise);
  }
}

function createIndicesResources(loader, indices, usage, frameState) {
  const { indexDataLoader } = indices;
  indices.indexDataLoader = undefined;

  if (usage.loadBuffer) {
    const indexBufferLoader = getIndexBufferLoader(
      loader,
      indexDataLoader,
      frameState,
    );

    const index = loader._geometryLoaders.length;
    loader._geometryLoaders.push(indexBufferLoader);
    // This can only execute once indexBufferLoader.process() has run and returns true
    // Save this finish callback by the loader index so it can be called
    // in process().
    loader._geometryCallbacks[index] = () => {
      indices.indexDatatype = indexBufferLoader.indexDatatype;
      indices.buffer = indexBufferLoader.buffer;
    };
  }

  if (usage.loadTypedArray) {
    const promise = loadIndicesTypedArray(loader, indices, indexDataLoader);
    loader._loaderPromises.push(promise);
  }
}

function createPrimitiveTextureLoaders(loader, primitive, frameState) {
  const { material, featureIds } = primitive;

  if (defined(material)) {
    for (const textureReader of getMaterialTextureReaders(material)) {
      if (defined(textureReader)) {
        createTextureLoader(loader, textureReader, frameState);
      }
    }
  }

  for (const featureId of featureIds) {
    if (featureId instanceof FeatureIdTexture) {
      createTextureLoader(loader, featureId.textureReader, frameState);
    }
  }
}

/**
 * Gets the texture readers of a material.
 *
 * @param {ModelComponents.Material} material
 * @returns {Array<ModelComponents.TextureReader|undefined>} The texture readers, with <code>undefined</code> for each texture that the material doesn't have.
 * @private
 */
function getMaterialTextureReaders(material) {
  const {
    specularGlossiness,
    metallicRoughness,
    specular,
    anisotropy,
    clearcoat,
  } = material;

  return [
    specularGlossiness?.diffuseTexture,
    specularGlossiness?.specularGlossinessTexture,
    metallicRoughness?.baseColorTexture,
    metallicRoughness?.metallicRoughnessTexture,
    specular?.specularTexture,
    specular?.specularColorTexture,
    anisotropy?.anisotropyTexture,
    clearcoat?.clearcoatTexture,
    clearcoat?.clearcoatRoughnessTexture,
    clearcoat?.clearcoatNormalTexture,
    material.emissiveTexture,
    material.normalTexture,
    material.occlusionTexture,
  ];
}

function createTextureLoader(loader, textureReader, frameState) {
  const textureLoader = ResourceCache.getTextureLoader({
    imageLoader: textureReader.imageLoader,
    textureReader: textureReader,
    frameState: frameState,
    asynchronous: loader._asynchronous,
  });

  const index = loader._textureLoaders.length;
  loader._textureLoaders.push(textureLoader);
  // This can only execute once textureLoader.process() has run and returns true
  // Save this finish callback by the loader index so it can be called
  // in process().
  loader._textureCallbacks[index] = () => {
    textureReader.texture = textureLoader.texture;
  };
}

function processLoaders(loader, frameState) {
  let ready = true;
  const geometryLoaders = loader._geometryLoaders;
  for (let i = 0; i < geometryLoaders.length; ++i) {
    const geometryReady = geometryLoaders[i].process(frameState);
    if (geometryReady && defined(loader._geometryCallbacks[i])) {
      loader._geometryCallbacks[i]();
      loader._geometryCallbacks[i] = undefined;
    }
    ready = ready && geometryReady;
  }

  // Metadata textures are needed for the model to be ready, even when
  // textures are loaded incrementally
  const metadataTexturesReady = processMetadataTextures(loader, frameState);
  ready = ready && metadataTexturesReady;

  if (ready) {
    // Geometry requires further processing
    loader._state = GltfLoaderState.POST_PROCESSING;
  }
}

function getMetadataLoader(loader) {
  // GPM data replaces the structural metadata when a model has both
  return loader._meshPrimitiveGpmLoader ?? loader._structuralMetadataLoader;
}

function processMetadataTextures(loader, frameState) {
  let ready = true;
  for (const { textureReader, textureLoader } of loader._metadataTextures) {
    let textureReady;
    try {
      textureReady = textureLoader.process(frameState);
    } catch (error) {
      const metadataLoader = getMetadataLoader(loader);
      throw metadataLoader.getError(metadataLoader.errorMessage, error);
    }

    if (textureReady) {
      textureReader.texture = textureLoader.texture;
    }
    ready = ready && textureReady;
  }

  return ready;
}

/**
 * Creates the textures of property tables, and the texture loaders of property textures.
 *
 * @param {GltfLoader} loader
 * @param {StructuralMetadata} structuralMetadata
 * @param {FrameState} frameState
 * @private
 */
function createMetadataTextures(loader, structuralMetadata, frameState) {
  const { propertyTables, propertyTextures } = structuralMetadata;
  for (const propertyTable of propertyTables) {
    propertyTable.texture = createTextureForPropertyTable(
      propertyTable,
      frameState.context,
    );
  }

  for (const propertyTexture of propertyTextures) {
    for (const property of Object.values(propertyTexture.properties)) {
      const textureReader = property.textureReader;
      const textureLoader = ResourceCache.getTextureLoader({
        imageLoader: textureReader.imageLoader,
        textureReader: textureReader,
        frameState: frameState,
        asynchronous: loader._asynchronous,
      });
      loader._metadataTextures.push({ textureReader, textureLoader });
    }
  }
}

function generateBuffers(loader, context) {
  for (const loadPlan of loader._primitiveLoadPlans.values()) {
    loadPlan.generateBuffers(context);
    if (loadPlan.needsOutlines) {
      // The glTF loader takes ownership of any buffers generated in the
      // post-process stage since they were created after the geometry loaders
      // finished. This way they can be destroyed when the loader is destroyed.
      gatherPostProcessBuffers(loader, loadPlan);
    }
  }
}

function gatherPostProcessBuffers(loader, primitiveLoadPlan) {
  const buffers = loader._postProcessBuffers;
  const primitive = primitiveLoadPlan.primitive;

  const outlineCoordinates = primitive.outlineCoordinates;
  if (defined(outlineCoordinates)) {
    // outline coordinates are always loaded as a buffer.
    buffers.push(outlineCoordinates.buffer);
  }

  // to do post-processing, all the attributes are loaded as typed arrays
  // so if a buffer exists, it was newly generated
  const attributes = primitive.attributes;
  for (let i = 0; i < attributes.length; i++) {
    const attribute = attributes[i];
    if (defined(attribute.buffer)) {
      buffers.push(attribute.buffer);
    }
  }

  // Similarly for the indices.
  const indices = primitive.indices;
  if (defined(indices) && defined(indices.buffer)) {
    buffers.push(indices.buffer);
  }
}

function getVertexDataLoader(
  loader,
  accessorId,
  semantic,
  primitive,
  draco,
  spzExtension,
) {
  const gltf = loader.gltfJson;
  const accessor = gltf.accessors[accessorId];
  const bufferViewId = accessor.bufferView;

  const vertexDataLoader = ResourceCache.getVertexDataLoader({
    gltf: gltf,
    gltfResource: loader._gltfResource,
    baseResource: loader._baseResource,
    bufferViewId: bufferViewId,
    primitive: primitive,
    draco: draco,
    spz: spzExtension,
    attributeSemantic: semantic,
    accessorId: accessorId,
  });

  return vertexDataLoader;
}

function getVertexBufferLoader(loader, vertexDataLoader, frameState) {
  const vertexBufferLoader = ResourceCache.getVertexBufferLoader({
    vertexDataLoader: vertexDataLoader,
    frameState: frameState,
    asynchronous: loader._asynchronous,
  });

  return vertexBufferLoader;
}

function getIndexDataLoader(loader, accessorId, primitive, draco) {
  const indexDataLoader = ResourceCache.getIndexDataLoader({
    gltf: loader.gltfJson,
    accessorId: accessorId,
    gltfResource: loader._gltfResource,
    baseResource: loader._baseResource,
    primitive: primitive,
    draco: draco,
  });

  return indexDataLoader;
}

function getIndexBufferLoader(loader, indexDataLoader, frameState) {
  const indexBufferLoader = ResourceCache.getIndexBufferLoader({
    indexDataLoader: indexDataLoader,
    frameState: frameState,
    asynchronous: loader._asynchronous,
  });

  return indexBufferLoader;
}

function getBufferViewLoader(loader, bufferViewId) {
  const bufferViewLoader = ResourceCache.getBufferViewLoader({
    gltf: loader.gltfJson,
    bufferViewId: bufferViewId,
    gltfResource: loader._gltfResource,
    baseResource: loader._baseResource,
  });

  loader._bufferViewLoaders.push(bufferViewLoader);

  return bufferViewLoader;
}

function loadDefaultAccessorValues(accessor, values) {
  const accessorType = accessor.type;
  if (accessorType === AttributeType.SCALAR) {
    return values.fill(0);
  }

  const MathType = AttributeType.getMathType(accessorType);
  return values.fill(MathType.clone(MathType.ZERO));
}

function loadAccessorValues(accessor, typedArray, values, useQuaternion) {
  const accessorType = accessor.type;
  const accessorCount = accessor.count;

  if (accessorType === AttributeType.SCALAR) {
    for (let i = 0; i < accessorCount; i++) {
      values[i] = typedArray[i];
    }
  } else if (accessorType === AttributeType.VEC4 && useQuaternion) {
    for (let i = 0; i < accessorCount; i++) {
      values[i] = Quaternion.unpack(typedArray, i * 4);
    }
  } else {
    const MathType = AttributeType.getMathType(accessorType);
    const numberOfComponents =
      AttributeType.getNumberOfComponents(accessorType);

    for (let i = 0; i < accessorCount; i++) {
      values[i] = MathType.unpack(typedArray, i * numberOfComponents);
    }
  }

  return values;
}

async function loadAccessorBufferView(
  loader,
  bufferViewLoader,
  accessor,
  useQuaternion,
  values,
) {
  const byteStride = getAccessorByteStride(loader.gltfJson, accessor);

  await bufferViewLoader.load();
  if (loader.isDestroyed()) {
    return;
  }

  const typedArray = getPackedTypedArray(
    accessor,
    byteStride,
    bufferViewLoader.typedArray,
  );

  useQuaternion = useQuaternion ?? false;
  loadAccessorValues(accessor, typedArray, values, useQuaternion);
}

function loadAccessor(loader, accessor, useQuaternion) {
  const values = new Array(accessor.count);

  const bufferViewId = accessor.bufferView;
  if (defined(bufferViewId)) {
    const bufferViewLoader = getBufferViewLoader(loader, bufferViewId);
    const promise = loadAccessorBufferView(
      loader,
      bufferViewLoader,
      accessor,
      useQuaternion,
      values,
    );
    loader._loaderPromises.push(promise);

    return values;
  }

  return loadDefaultAccessorValues(accessor, values);
}

function loadAccessorTypedArray(loader, accessor) {
  const values = ComponentDatatype.createTypedArray(
    accessor.componentType,
    accessor.count * AttributeType.getNumberOfComponents(accessor.type),
  );

  if (!defined(accessor.bufferView)) {
    return values;
  }

  const bufferViewLoader = getBufferViewLoader(loader, accessor.bufferView);

  const byteStride = getAccessorByteStride(loader.gltfJson, accessor);

  const promise = bufferViewLoader.load().then(() => {
    if (loader.isDestroyed()) {
      return;
    }
    const result = getPackedTypedArray(
      accessor,
      byteStride,
      bufferViewLoader.typedArray,
    );
    values.set(result);
  });

  loader._loaderPromises.push(promise);

  return values;
}

function fromArray(MathType, values) {
  if (!defined(values)) {
    return undefined;
  }

  if (MathType === Number) {
    return values[0];
  }

  return MathType.unpack(values);
}

function getDefault(MathType) {
  if (MathType === Number) {
    return 0.0;
  }

  return new MathType(); // defaults to 0.0 for all types
}

function getQuantizationDivisor(componentDatatype) {
  switch (componentDatatype) {
    case ComponentDatatype.BYTE:
      return 127;
    case ComponentDatatype.UNSIGNED_BYTE:
      return 255;
    case ComponentDatatype.SHORT:
      return 32767;
    case ComponentDatatype.UNSIGNED_SHORT:
      return 65535;
    default:
      return 1.0;
  }
}

const minimumBoundsByType = {
  VEC2: new Cartesian2(-1.0, -1.0),
  VEC3: new Cartesian3(-1.0, -1.0, -1.0),
  VEC4: new Cartesian4(-1.0, -1.0, -1.0, -1.0),
};

function dequantizeMinMax(attribute, VectorType) {
  const divisor = getQuantizationDivisor(attribute.componentDatatype);
  const minimumBound = minimumBoundsByType[attribute.type];

  // dequantized = max(quantized / divisor, -1.0)
  let min = attribute.min;
  if (defined(min)) {
    min = VectorType.divideByScalar(min, divisor, min);
    min = VectorType.maximumByComponent(min, minimumBound, min);
  }

  let max = attribute.max;
  if (defined(max)) {
    max = VectorType.divideByScalar(max, divisor, max);
    max = VectorType.maximumByComponent(max, minimumBound, max);
  }

  attribute.min = min;
  attribute.max = max;
}

function setQuantizationFromWeb3dQuantizedAttributes(
  extension,
  attribute,
  MathType,
) {
  const decodeMatrix = extension.decodeMatrix;
  const decodedMin = fromArray(MathType, extension.decodedMin);
  const decodedMax = fromArray(MathType, extension.decodedMax);

  if (defined(decodedMin) && defined(decodedMax)) {
    attribute.min = decodedMin;
    attribute.max = decodedMax;
  }

  const quantization = new ModelComponents.Quantization();
  quantization.componentDatatype = attribute.componentDatatype;
  quantization.type = attribute.type;

  if (decodeMatrix.length === 4) {
    quantization.quantizedVolumeOffset = decodeMatrix[2];
    quantization.quantizedVolumeStepSize = decodeMatrix[0];
  } else if (decodeMatrix.length === 9) {
    quantization.quantizedVolumeOffset = new Cartesian2(
      decodeMatrix[6],
      decodeMatrix[7],
    );
    quantization.quantizedVolumeStepSize = new Cartesian2(
      decodeMatrix[0],
      decodeMatrix[4],
    );
  } else if (decodeMatrix.length === 16) {
    quantization.quantizedVolumeOffset = new Cartesian3(
      decodeMatrix[12],
      decodeMatrix[13],
      decodeMatrix[14],
    );
    quantization.quantizedVolumeStepSize = new Cartesian3(
      decodeMatrix[0],
      decodeMatrix[5],
      decodeMatrix[10],
    );
  } else if (decodeMatrix.length === 25) {
    quantization.quantizedVolumeOffset = new Cartesian4(
      decodeMatrix[20],
      decodeMatrix[21],
      decodeMatrix[22],
      decodeMatrix[23],
    );
    quantization.quantizedVolumeStepSize = new Cartesian4(
      decodeMatrix[0],
      decodeMatrix[6],
      decodeMatrix[12],
      decodeMatrix[18],
    );
  }

  attribute.quantization = quantization;
}

function createAttribute(gltf, accessorId, name, semantic, setIndex) {
  const accessor = gltf.accessors[accessorId];
  const MathType = AttributeType.getMathType(accessor.type);
  const normalized = accessor.normalized ?? false;

  const attribute = new Attribute();
  attribute.name = name;
  attribute.semantic = semantic;
  attribute.setIndex = setIndex;
  attribute.constant = getDefault(MathType);
  attribute.componentDatatype = accessor.componentType;
  attribute.normalized = normalized;
  attribute.count = accessor.count;
  attribute.type = accessor.type;
  attribute.min = fromArray(MathType, accessor.min);
  attribute.max = fromArray(MathType, accessor.max);
  attribute.byteOffset = accessor.byteOffset;
  attribute.byteStride = getAccessorByteStride(gltf, accessor);

  if (hasExtension(accessor, "WEB3D_quantized_attributes")) {
    setQuantizationFromWeb3dQuantizedAttributes(
      accessor.extensions.WEB3D_quantized_attributes,
      attribute,
      MathType,
    );
  }

  const isQuantizable =
    attribute.semantic === VertexAttributeSemantic.POSITION ||
    attribute.semantic === VertexAttributeSemantic.NORMAL ||
    attribute.semantic === VertexAttributeSemantic.TANGENT ||
    attribute.semantic === VertexAttributeSemantic.TEXCOORD ||
    attribute.semantic === VertexAttributeSemantic.FEATURE_ID ||
    attribute.semantic === VertexAttributeSemantic.SCALE ||
    attribute.semantic === VertexAttributeSemantic.ROTATION;

  // In the glTF 2.0 spec, min and max are not affected by the normalized flag.
  // However, for KHR_mesh_quantization, min and max must be dequantized for
  // normalized values, else the bounding sphere will be computed incorrectly.
  const hasKhrMeshQuantization = gltf.extensionsRequired?.includes(
    "KHR_mesh_quantization",
  );

  if (hasKhrMeshQuantization && normalized && isQuantizable) {
    dequantizeMinMax(attribute, MathType);
  }

  return attribute;
}

function getSetIndex(gltfSemantic) {
  const setIndexRegex = /^\w+_(\d+)$/;
  const setIndexMatch = setIndexRegex.exec(gltfSemantic);
  if (setIndexMatch !== null) {
    return parseInt(setIndexMatch[1]);
  }
  return undefined;
}

const scratchSemanticInfo = {
  gltfSemantic: undefined,
  renamedSemantic: undefined,
  modelSemantic: undefined,
};

function getSemanticInfo(loader, semanticType, gltfSemantic) {
  // For .b3dm, rename _BATCHID (or the legacy BATCHID) to _FEATURE_ID_0
  // in the generated model components for compatibility with EXT_mesh_features
  let renamedSemantic = gltfSemantic;
  if (
    loader._renameBatchIdSemantic &&
    (gltfSemantic === "_BATCHID" || gltfSemantic === "BATCHID")
  ) {
    renamedSemantic = "_FEATURE_ID_0";
  }

  const modelSemantic = semanticType.fromGltfSemantic(renamedSemantic);

  const semanticInfo = scratchSemanticInfo;
  semanticInfo.gltfSemantic = gltfSemantic;
  semanticInfo.renamedSemantic = renamedSemantic;
  semanticInfo.modelSemantic = modelSemantic;

  return semanticInfo;
}

function isClassificationAttribute(attributeSemantic) {
  // Classification models only use the position, texcoord, and feature ID attributes.
  const isPositionAttribute =
    attributeSemantic === VertexAttributeSemantic.POSITION;
  const isFeatureIdAttribute =
    attributeSemantic === VertexAttributeSemantic.FEATURE_ID;
  const isTexcoordAttribute =
    attributeSemantic === VertexAttributeSemantic.TEXCOORD;

  return isPositionAttribute || isFeatureIdAttribute || isTexcoordAttribute;
}

function setSplatPositionMinMax(attribute) {
  const positions = attribute.typedArray;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];

    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }

  attribute.min = new Cartesian3(minX, minY, minZ);
  attribute.max = new Cartesian3(maxX, maxY, maxZ);
}

/**
 * Loads the values of an attribute into its typed array.
 *
 * @param {GltfLoader} loader
 * @param {ModelComponents.Attribute} attribute
 * @param {GltfVertexDataLoader} vertexDataLoader
 * @param {boolean} hasBuffer Whether the attribute also has a buffer
 * @param {boolean} isSplatPosition Whether the attribute has the positions of Gaussian splats
 * @returns {Promise<void>} A promise that resolves when the typed array is set.
 * @private
 */
async function loadAttributeTypedArray(
  loader,
  attribute,
  vertexDataLoader,
  hasBuffer,
  isSplatPosition,
) {
  await vertexDataLoader.load();
  if (loader.isDestroyed() || vertexDataLoader.isDestroyed()) {
    return;
  }

  attribute.typedArray = vertexDataLoader.getPackedTypedArray(attribute);
  if (defined(vertexDataLoader.quantization)) {
    attribute.quantization = vertexDataLoader.quantization;
  }

  if (!hasBuffer) {
    // If the buffer isn't loaded, then the accessor's byteOffset and
    // byteStride should be ignored, since values are only available in a
    // tightly packed typed array
    attribute.byteOffset = 0;
    attribute.byteStride = undefined;
  }

  if (isSplatPosition) {
    setSplatPositionMinMax(attribute);
  }
}

function loadAttribute(
  loader,
  accessorId,
  semanticInfo,
  primitive,
  draco,
  spz,
) {
  const gltf = loader.gltfJson;
  const accessor = gltf.accessors[accessorId];
  const bufferViewId = accessor.bufferView;

  const gltfSemantic = semanticInfo.gltfSemantic;
  const renamedSemantic = semanticInfo.renamedSemantic;
  const modelSemantic = semanticInfo.modelSemantic;

  const setIndex = defined(modelSemantic)
    ? getSetIndex(renamedSemantic)
    : undefined;

  const name = gltfSemantic;
  const attribute = createAttribute(
    gltf,
    accessorId,
    name,
    modelSemantic,
    setIndex,
  );

  // SPZ decompression only handles a fixed set of Gaussian splat semantics.
  // Non-SPZ attributes (e.g. _FEATURE_ID_0) whose accessors lack a
  // bufferView must fall through to the zero-initialized default rather than
  // being routed through the SPZ loader (which would leave them undefined).
  // isSpzSemantic is the shared source of truth (see GltfSpzLoader).
  const isSpzDecodable = defined(spz) && isSpzSemantic(gltfSemantic);
  const effectiveSpz = isSpzDecodable ? spz : undefined;

  if (!defined(draco) && !defined(bufferViewId) && !defined(effectiveSpz)) {
    return attribute;
  }

  const isDraco =
    defined(draco) &&
    defined(draco.attributes) &&
    defined(draco.attributes[gltfSemantic]);
  const isSpz = defined(effectiveSpz);

  if (isDraco || isSpz) {
    // The accessor's byteOffset and byteStride should be ignored for Draco
    // and SPZ. Each attribute is tightly packed in its own buffer after decode.
    attribute.byteOffset = 0;
    attribute.byteStride = undefined;
  }

  const vertexDataLoader = getVertexDataLoader(
    loader,
    accessorId,
    gltfSemantic,
    primitive,
    draco,
    effectiveSpz,
  );
  attribute.vertexDataLoader = vertexDataLoader;
  loader._dataLoaders.push(vertexDataLoader);

  return attribute;
}

async function loadIndicesTypedArray(loader, indices, indexDataLoader) {
  await indexDataLoader.load();
  if (loader.isDestroyed() || indexDataLoader.isDestroyed()) {
    return;
  }

  indices.indexDatatype = indexDataLoader.indexDatatype;
  indices.typedArray = indexDataLoader.getPackedTypedArray();
}

function loadIndices(loader, accessorId, primitive) {
  const accessor = loader.gltfJson.accessors[accessorId];
  const bufferViewId = accessor.bufferView;
  // Infer compression / extensions directly from the glTF primitive instead of passing in flags
  const extensions = primitive.extensions ?? Frozen.EMPTY_OBJECT;
  const draco = extensions.KHR_draco_mesh_compression;

  if (!defined(draco) && !defined(bufferViewId)) {
    return undefined;
  }

  const indices = new Indices();
  indices.count = accessor.count;

  const indexDataLoader = getIndexDataLoader(
    loader,
    accessorId,
    primitive,
    draco,
  );
  indices.indexDataLoader = indexDataLoader;
  loader._dataLoaders.push(indexDataLoader);

  return indices;
}

/**
 * Loads the typed arrays that a primitive's outlines are generated from.
 *
 * @param {GltfLoader} loader
 * @param {PrimitiveLoadPlan} loadPlan
 * @private
 */
function loadOutlineTypedArrays(loader, loadPlan) {
  for (const { attribute } of loadPlan.attributePlans) {
    const { vertexDataLoader } = attribute;
    if (defined(vertexDataLoader)) {
      attribute.vertexDataLoader = undefined;
      loader._loaderPromises.push(
        loadAttributeTypedArray(
          loader,
          attribute,
          vertexDataLoader,
          false,
          false,
        ),
      );
    }
  }

  if (defined(loadPlan.indicesPlan)) {
    const { indices } = loadPlan.indicesPlan;
    const { indexDataLoader } = indices;
    indices.indexDataLoader = undefined;
    loader._loaderPromises.push(
      loadIndicesTypedArray(loader, indices, indexDataLoader),
    );
  }
}

function loadTexture(
  loader,
  textureInfo,
  minificationFilterOverride,
  magnificationFilterOverride,
) {
  const gltf = loader.gltfJson;
  const imageId = GltfLoaderUtil.getImageIdFromTexture({
    gltf: gltf,
    textureId: textureInfo.index,
  });

  if (!defined(imageId)) {
    return undefined;
  }

  const textureReader = GltfLoaderUtil.createModelTextureReader({
    gltf: gltf,
    textureInfo: textureInfo,
  });
  textureReader.minFilter =
    minificationFilterOverride ?? textureReader.minFilter;
  textureReader.magFilter =
    magnificationFilterOverride ?? textureReader.magFilter;

  const imageLoader = ResourceCache.getImageLoader({
    gltf: gltf,
    imageId: imageId,
    gltfResource: loader._gltfResource,
    baseResource: loader._baseResource,
  });

  textureReader.imageLoader = imageLoader;
  loader._imageLoaders.push(imageLoader);

  return textureReader;
}

/**
 * Load textures and parse factors for the KHR_materials_pbrSpecularGlossiness extension
 * @param {GltfLoader} loader
 * @param {object} specularGlossinessInfo The contents of the KHR_materials_pbrSpecularGlossiness extension in the parsed glTF JSON
 * @returns {ModelComponents.SpecularGlossiness}
 * @private
 */
function loadSpecularGlossiness(loader, specularGlossinessInfo) {
  const {
    diffuseTexture,
    specularGlossinessTexture,
    diffuseFactor,
    specularFactor,
    glossinessFactor,
  } = specularGlossinessInfo;

  const specularGlossiness = new SpecularGlossiness();
  if (defined(diffuseTexture)) {
    specularGlossiness.diffuseTexture = loadTexture(loader, diffuseTexture);
  }
  if (defined(specularGlossinessTexture)) {
    specularGlossiness.specularGlossinessTexture = loadTexture(
      loader,
      specularGlossinessTexture,
    );
  }
  specularGlossiness.diffuseFactor = fromArray(Cartesian4, diffuseFactor);
  specularGlossiness.specularFactor = fromArray(Cartesian3, specularFactor);
  specularGlossiness.glossinessFactor = glossinessFactor;

  return specularGlossiness;
}

/**
 * Load textures and parse factors for a metallic-roughness PBR model in a glTF material
 * @param {GltfLoader} loader
 * @param {object} metallicRoughnessInfo The contents of a pbrMetallicRoughness property in the parsed glTF JSON
 * @returns {ModelComponents.MetallicRoughness}
 * @private
 */
function loadMetallicRoughness(loader, metallicRoughnessInfo) {
  const {
    baseColorTexture,
    metallicRoughnessTexture,
    baseColorFactor,
    metallicFactor,
    roughnessFactor,
  } = metallicRoughnessInfo;

  const metallicRoughness = new MetallicRoughness();
  if (defined(baseColorTexture)) {
    metallicRoughness.baseColorTexture = loadTexture(loader, baseColorTexture);
  }
  if (defined(metallicRoughnessTexture)) {
    metallicRoughness.metallicRoughnessTexture = loadTexture(
      loader,
      metallicRoughnessTexture,
    );
  }
  metallicRoughness.baseColorFactor = fromArray(Cartesian4, baseColorFactor);
  metallicRoughness.metallicFactor = metallicFactor;
  metallicRoughness.roughnessFactor = roughnessFactor;

  return metallicRoughness;
}

function loadSpecular(loader, specularInfo) {
  const {
    specularFactor,
    specularTexture,
    specularColorFactor,
    specularColorTexture,
  } = specularInfo;

  const specular = new Specular();
  if (defined(specularTexture)) {
    specular.specularTexture = loadTexture(loader, specularTexture);
  }
  if (defined(specularColorTexture)) {
    specular.specularColorTexture = loadTexture(loader, specularColorTexture);
  }
  specular.specularFactor = specularFactor;
  specular.specularColorFactor = fromArray(Cartesian3, specularColorFactor);

  return specular;
}

function loadAnisotropy(loader, anisotropyInfo) {
  const {
    anisotropyStrength = Anisotropy.DEFAULT_ANISOTROPY_STRENGTH,
    anisotropyRotation = Anisotropy.DEFAULT_ANISOTROPY_ROTATION,
    anisotropyTexture,
  } = anisotropyInfo;

  const anisotropy = new Anisotropy();
  if (defined(anisotropyTexture)) {
    anisotropy.anisotropyTexture = loadTexture(loader, anisotropyTexture);
  }
  anisotropy.anisotropyStrength = anisotropyStrength;
  anisotropy.anisotropyRotation = anisotropyRotation;

  return anisotropy;
}

function loadClearcoat(loader, clearcoatInfo) {
  const {
    clearcoatFactor = Clearcoat.DEFAULT_CLEARCOAT_FACTOR,
    clearcoatTexture,
    clearcoatRoughnessFactor = Clearcoat.DEFAULT_CLEARCOAT_ROUGHNESS_FACTOR,
    clearcoatRoughnessTexture,
    clearcoatNormalTexture,
  } = clearcoatInfo;

  const clearcoat = new Clearcoat();
  if (defined(clearcoatTexture)) {
    clearcoat.clearcoatTexture = loadTexture(loader, clearcoatTexture);
  }
  if (defined(clearcoatRoughnessTexture)) {
    clearcoat.clearcoatRoughnessTexture = loadTexture(
      loader,
      clearcoatRoughnessTexture,
    );
  }
  if (defined(clearcoatNormalTexture)) {
    clearcoat.clearcoatNormalTexture = loadTexture(
      loader,
      clearcoatNormalTexture,
    );
  }
  clearcoat.clearcoatFactor = clearcoatFactor;
  clearcoat.clearcoatRoughnessFactor = clearcoatRoughnessFactor;

  return clearcoat;
}

/**
 * Load properties for the BENTLEY_materials_planar_fill extension.
 *
 * Note: The wireframeFill property is loaded but is currently a NO-OP in the
 * rendering pipeline. CesiumJS does not yet have a proper wireframe rendering
 * mode, so this value is stored for completeness but has no effect on rendering.
 * See https://github.com/CesiumGS/cesium/issues/13620 and
 * MaterialPipelineStage.js for more details.
 *
 * @param {object} planarFillInfo The contents of the BENTLEY_materials_planar_fill extension in the parsed glTF JSON
 * @returns {ModelComponents.PlanarFill}
 * @private
 */
function loadPlanarFill(planarFillInfo) {
  return new PlanarFill(planarFillInfo);
}

function loadLineStyle(lineStyleInfo) {
  if (!defined(lineStyleInfo)) {
    return undefined;
  }

  const lineStyle = new LineStyle();

  if (defined(lineStyleInfo.width)) {
    const width = lineStyleInfo.width;
    if (width > 0 && Math.floor(width) === width) {
      lineStyle.width = width;
    }
  }

  if (defined(lineStyleInfo.pattern)) {
    const pattern = lineStyleInfo.pattern;
    if (pattern >= 0 && pattern <= 65535 && Math.floor(pattern) === pattern) {
      lineStyle.pattern = pattern;
    }
  }

  if (!defined(lineStyle.width) && !defined(lineStyle.pattern)) {
    return undefined;
  }

  return lineStyle;
}

/**
 * Load textures and parse factors and flags for a glTF material
 *
 * @param {GltfLoader} loader
 * @param {object} gltfMaterial An entry from the <code>.materials</code> array in the glTF JSON
 * @returns {ModelComponents.Material}
 * @private
 */
function loadMaterial(loader, gltfMaterial) {
  const material = new Material();

  const extensions = gltfMaterial.extensions ?? Frozen.EMPTY_OBJECT;
  const pbrSpecularGlossiness = extensions.KHR_materials_pbrSpecularGlossiness;
  const pbrSpecular = extensions.KHR_materials_specular;
  const pbrAnisotropy = extensions.KHR_materials_anisotropy;
  const pbrClearcoat = extensions.KHR_materials_clearcoat;
  const pbrMetallicRoughness = gltfMaterial.pbrMetallicRoughness;
  const planarFill = extensions.BENTLEY_materials_planar_fill;
  const pbrEmissiveStrength = extensions.KHR_materials_emissive_strength;

  material.unlit = defined(extensions.KHR_materials_unlit);

  if (defined(pbrSpecularGlossiness)) {
    material.specularGlossiness = loadSpecularGlossiness(
      loader,
      pbrSpecularGlossiness,
    );
  } else {
    if (defined(pbrMetallicRoughness)) {
      material.metallicRoughness = loadMetallicRoughness(
        loader,
        pbrMetallicRoughness,
      );
    }
    if (defined(pbrSpecular) && !material.unlit) {
      material.specular = loadSpecular(loader, pbrSpecular);
    }
    if (defined(pbrAnisotropy) && !material.unlit) {
      material.anisotropy = loadAnisotropy(loader, pbrAnisotropy);
    }
    if (defined(pbrClearcoat) && !material.unlit) {
      material.clearcoat = loadClearcoat(loader, pbrClearcoat);
    }
  }

  // Top level textures
  if (defined(gltfMaterial.emissiveTexture)) {
    material.emissiveTexture = loadTexture(
      loader,
      gltfMaterial.emissiveTexture,
    );
  }
  // Normals aren't used for classification, so don't load the normal texture.
  if (defined(gltfMaterial.normalTexture) && !loader._loadForClassification) {
    material.normalTexture = loadTexture(loader, gltfMaterial.normalTexture);
  }
  if (defined(gltfMaterial.occlusionTexture)) {
    material.occlusionTexture = loadTexture(
      loader,
      gltfMaterial.occlusionTexture,
    );
  }
  material.emissiveFactor = fromArray(Cartesian3, gltfMaterial.emissiveFactor);

  if (defined(pbrEmissiveStrength)) {
    material.emissiveStrength = pbrEmissiveStrength;
  }

  material.alphaMode = gltfMaterial.alphaMode;
  material.alphaCutoff = gltfMaterial.alphaCutoff;
  material.doubleSided = gltfMaterial.doubleSided;

  // BENTLEY_materials_planar_fill extension
  if (defined(planarFill)) {
    material.planarFill = loadPlanarFill(planarFill);
  }

  // BENTLEY_materials_point_style extension
  const pointStyleExtension = extensions.BENTLEY_materials_point_style;
  if (defined(pointStyleExtension) && defined(pointStyleExtension.diameter)) {
    const diameter = pointStyleExtension.diameter;
    // The spec requires a positive integer, but we floor non-integers as a best effort.
    if (diameter >= 1) {
      material.pointDiameter = Math.floor(diameter);
    }
  }

  material.lineStyle = loadLineStyle(extensions.BENTLEY_materials_line_style);

  return material;
}

// for EXT_mesh_features
function loadFeatureIdAttribute(featureIds, positionalLabel) {
  const featureIdAttribute = new FeatureIdAttribute();
  featureIdAttribute.featureCount = featureIds.featureCount;
  featureIdAttribute.nullFeatureId = featureIds.nullFeatureId;
  featureIdAttribute.propertyTableId = featureIds.propertyTable;
  featureIdAttribute.setIndex = featureIds.attribute;
  featureIdAttribute.label = featureIds.label;
  featureIdAttribute.positionalLabel = positionalLabel;
  return featureIdAttribute;
}

// for backwards compatibility with EXT_feature_metadata
function loadFeatureIdAttributeLegacy(
  gltfFeatureIdAttribute,
  featureTableId,
  featureCount,
  positionalLabel,
) {
  const featureIdAttribute = new FeatureIdAttribute();
  const featureIds = gltfFeatureIdAttribute.featureIds;
  featureIdAttribute.featureCount = featureCount;
  featureIdAttribute.propertyTableId = featureTableId;
  featureIdAttribute.setIndex = getSetIndex(featureIds.attribute);
  featureIdAttribute.positionalLabel = positionalLabel;
  return featureIdAttribute;
}

// implicit ranges do not exist in EXT_mesh_features and EXT_instance_features,
// but both default to the vertex/instance ID which is like
// an implicit range of {offset: 0, repeat: 1}
function loadDefaultFeatureIds(featureIds, positionalLabel) {
  const featureIdRange = new FeatureIdImplicitRange();
  featureIdRange.propertyTableId = featureIds.propertyTable;
  featureIdRange.featureCount = featureIds.featureCount;
  featureIdRange.nullFeatureId = featureIds.nullFeatureId;
  featureIdRange.label = featureIds.label;
  featureIdRange.positionalLabel = positionalLabel;
  featureIdRange.offset = 0;
  featureIdRange.repeat = 1;
  return featureIdRange;
}

// for backwards compatibility with EXT_feature_metadata
function loadFeatureIdImplicitRangeLegacy(
  gltfFeatureIdAttribute,
  featureTableId,
  featureCount,
  positionalLabel,
) {
  const featureIdRange = new FeatureIdImplicitRange();
  const featureIds = gltfFeatureIdAttribute.featureIds;
  featureIdRange.propertyTableId = featureTableId;
  featureIdRange.featureCount = featureCount;

  // constant/divisor was renamed to offset/repeat
  featureIdRange.offset = featureIds.constant ?? 0;
  // The default is now undefined
  const divisor = featureIds.divisor ?? 0;
  featureIdRange.repeat = divisor === 0 ? undefined : divisor;

  featureIdRange.positionalLabel = positionalLabel;
  return featureIdRange;
}

// for EXT_mesh_features
function loadFeatureIdTexture(loader, gltfFeatureIdTexture, positionalLabel) {
  const featureIdTexture = new FeatureIdTexture();

  featureIdTexture.featureCount = gltfFeatureIdTexture.featureCount;
  featureIdTexture.nullFeatureId = gltfFeatureIdTexture.nullFeatureId;
  featureIdTexture.propertyTableId = gltfFeatureIdTexture.propertyTable;
  featureIdTexture.label = gltfFeatureIdTexture.label;
  featureIdTexture.positionalLabel = positionalLabel;

  const textureInfo = gltfFeatureIdTexture.texture;
  featureIdTexture.textureReader = loadTexture(
    loader,
    textureInfo,
    // Feature ID textures require nearest sampling. Only the filters are
    // overridden so the wrap modes declared by the glTF are preserved.
    TextureMinificationFilter.NEAREST,
    TextureMagnificationFilter.NEAREST,
  );

  // Though the new channel index is more future-proof, this implementation
  // only supports RGBA textures. At least for now, the string representation
  // is more useful for generating shader code.
  const channels = defined(textureInfo.channels) ? textureInfo.channels : [0];
  const channelString = channels
    .map(function (channelIndex) {
      return "rgba".charAt(channelIndex);
    })
    .join("");
  featureIdTexture.textureReader.channels = channelString;

  return featureIdTexture;
}

// for backwards compatibility with EXT_feature_metadata
function loadFeatureIdTextureLegacy(
  loader,
  gltfFeatureIdTexture,
  featureTableId,
  featureCount,
  positionalLabel,
) {
  const featureIdTexture = new FeatureIdTexture();
  const featureIds = gltfFeatureIdTexture.featureIds;
  const textureInfo = featureIds.texture;
  featureIdTexture.featureCount = featureCount;
  featureIdTexture.propertyTableId = featureTableId;
  featureIdTexture.textureReader = loadTexture(
    loader,
    textureInfo,
    // Feature ID textures require nearest sampling. Only the filters are
    // overridden so the wrap modes declared by the glTF are preserved.
    TextureMinificationFilter.NEAREST,
    TextureMagnificationFilter.NEAREST,
  );

  featureIdTexture.textureReader.channels = featureIds.channels;
  featureIdTexture.positionalLabel = positionalLabel;

  return featureIdTexture;
}

function loadMorphTarget(loader, target, primitiveLoadPlan) {
  const morphTarget = new MorphTarget();

  // Don't pass in primitive or draco object since morph targets can't be draco compressed
  const primitive = undefined;
  const draco = undefined;
  const spz = undefined;

  for (const semantic in target) {
    if (!target.hasOwnProperty(semantic)) {
      continue;
    }
    const accessorId = target[semantic];

    const semanticInfo = getSemanticInfo(
      loader,
      VertexAttributeSemantic,
      semantic,
    );

    const attribute = loadAttribute(
      loader,
      accessorId,
      semanticInfo,
      primitive,
      draco,
      spz,
    );
    morphTarget.attributes.push(attribute);

    // The load plan doesn't need to distinguish morph target attributes from
    // regular attributes
    primitiveLoadPlan.attributePlans.push(
      new PrimitiveLoadPlan.AttributeLoadPlan(attribute),
    );
  }

  return morphTarget;
}

function fetchSpzExtensionFrom(extensions) {
  const gaussianSplatting = extensions?.KHR_gaussian_splatting;
  const gsExtensions = gaussianSplatting?.extensions;
  const spz = gsExtensions?.KHR_gaussian_splatting_compression_spz_2;
  if (defined(spz)) {
    return spz;
  }

  return undefined;
}

function getEdgeVisibilityMaterialColor(loader, materialIndex) {
  if (!defined(materialIndex)) {
    return undefined;
  }

  const materials = loader.gltfJson.materials;
  if (
    !defined(materials) ||
    materialIndex < 0 ||
    materialIndex >= materials.length
  ) {
    return undefined;
  }

  const material = materials[materialIndex];
  if (!defined(material)) {
    return undefined;
  }

  const metallicRoughness =
    material.pbrMetallicRoughness ?? Frozen.EMPTY_OBJECT;
  const color = fromArray(Cartesian4, metallicRoughness.baseColorFactor);

  if (defined(color)) {
    return color;
  }

  return new Cartesian4(1.0, 1.0, 1.0, 1.0);
}

function getLineStringPrimitiveRestartValue(componentType) {
  switch (componentType) {
    case ComponentDatatype.UNSIGNED_BYTE:
      return 255;
    case ComponentDatatype.UNSIGNED_SHORT:
      return 65535;
    case ComponentDatatype.UNSIGNED_INT:
      return 4294967295;
    default:
      throw new RuntimeError(
        "EXT_mesh_primitive_edge_visibility line strings indices must use unsigned scalar component types.",
      );
  }
}

function loadEdgeVisibilityLineStrings(
  loader,
  lineStringDefinitions,
  defaultMaterialIndex,
) {
  if (!defined(lineStringDefinitions) || lineStringDefinitions.length === 0) {
    return undefined;
  }

  const result = new Array(lineStringDefinitions.length);
  for (let i = 0; i < lineStringDefinitions.length; i++) {
    const definition = lineStringDefinitions[i] ?? Frozen.EMPTY_OBJECT;
    const accessorId = definition.indices;
    const accessor = loader.gltfJson.accessors[accessorId];

    if (!defined(accessor)) {
      throw new RuntimeError("Edge visibility line string accessor not found!");
    }

    const indices = loadAccessorTypedArray(loader, accessor);
    const restartIndex = getLineStringPrimitiveRestartValue(
      accessor.componentType,
    );
    const materialIndex = defined(definition.material)
      ? definition.material
      : defaultMaterialIndex;

    result[i] = {
      indices: indices,
      restartIndex: restartIndex,
      componentType: accessor.componentType,
      materialColor: getEdgeVisibilityMaterialColor(loader, materialIndex),
    };
  }

  return result;
}

function loadEdgeVisibility(loader, edgeVisibilityExtension) {
  if (!defined(edgeVisibilityExtension)) {
    return undefined;
  }

  const edgeVisibility = {};

  const visibilityAccessorId = edgeVisibilityExtension.visibility;
  if (defined(visibilityAccessorId)) {
    const visibilityAccessor = loader.gltfJson.accessors[visibilityAccessorId];
    if (!defined(visibilityAccessor)) {
      throw new RuntimeError("Edge visibility accessor not found!");
    }
    edgeVisibility.visibility = loadAccessorTypedArray(
      loader,
      visibilityAccessor,
    );
  }

  edgeVisibility.materialColor = getEdgeVisibilityMaterialColor(
    loader,
    edgeVisibilityExtension.material,
  );

  if (defined(edgeVisibilityExtension.silhouetteNormals)) {
    const silhouetteNormalsAccessor =
      loader.gltfJson.accessors[edgeVisibilityExtension.silhouetteNormals];
    if (defined(silhouetteNormalsAccessor)) {
      // Packed typed array (x0,y0,z0, x1,y1,z1, ...), not an array of
      // Cartesian3s. Avoids a large JS heap cost for edge-heavy tiles.
      edgeVisibility.silhouetteNormals = loadAccessorTypedArray(
        loader,
        silhouetteNormalsAccessor,
      );
    }
  }

  if (defined(edgeVisibilityExtension.lineStrings)) {
    edgeVisibility.lineStrings = loadEdgeVisibilityLineStrings(
      loader,
      edgeVisibilityExtension.lineStrings,
      edgeVisibilityExtension.material,
    );
  }

  return edgeVisibility;
}

/**
 * Load resources associated with a mesh primitive for a glTF node
 * @param {GltfLoader} loader
 * @param {object} gltfPrimitive One of the primitives in a mesh
 * @returns {ModelComponents.Primitive}
 * @private
 */
function loadPrimitive(loader, gltfPrimitive) {
  const primitive = new Primitive();
  const primitivePlan = new PrimitiveLoadPlan(primitive);
  loader._primitiveLoadPlans.set(primitive, primitivePlan);

  const materialId = gltfPrimitive.material;
  if (defined(materialId)) {
    primitive.material = loadMaterial(
      loader,
      loader.gltfJson.materials[materialId],
    );
  }

  const extensions = gltfPrimitive.extensions ?? Frozen.EMPTY_OBJECT;

  const polygonExtension = extensions.EXT_mesh_polygon;
  if (defined(polygonExtension)) {
    primitive.polygon = loadMeshPolygonExtension(
      loader,
      gltfPrimitive,
      polygonExtension,
    );
  }

  // @deprecated CESIUM_mesh_vector to be removed after v1.142 release.
  const meshVectorExtension = extensions.CESIUM_mesh_vector;
  if (defined(meshVectorExtension)) {
    primitive.vector = loadMeshVectorExtension(loader, meshVectorExtension);
  }

  const outlineExtension = extensions.CESIUM_primitive_outline;
  if (loader._loadPrimitiveOutline && defined(outlineExtension)) {
    primitivePlan.needsOutlines = true;
    primitivePlan.outlineIndices = loadPrimitiveOutline(
      loader,
      outlineExtension,
      primitivePlan,
    );
  }

  primitive.edgeVisibility = loadEdgeVisibility(
    loader,
    extensions.EXT_mesh_primitive_edge_visibility,
  );

  //support the latest glTF spec and the legacy extension
  const spzExtension = fetchSpzExtensionFrom(extensions);

  if (defined(spzExtension)) {
    primitivePlan.needsGaussianSplats = true;
  }

  const loadForClassification = loader._loadForClassification;
  const draco = extensions.KHR_draco_mesh_compression;

  const attributes = gltfPrimitive.attributes;
  if (defined(attributes)) {
    for (const semantic in attributes) {
      if (!attributes.hasOwnProperty(semantic)) {
        continue;
      }
      const accessorId = attributes[semantic];
      const semanticInfo = getSemanticInfo(
        loader,
        VertexAttributeSemantic,
        semantic,
      );

      const modelSemantic = semanticInfo.modelSemantic;
      if (loadForClassification && !isClassificationAttribute(modelSemantic)) {
        continue;
      }

      const attribute = loadAttribute(
        loader,
        accessorId,
        semanticInfo,
        gltfPrimitive,
        draco,
        spzExtension,
      );

      primitivePlan.attributePlans.push(
        new PrimitiveLoadPlan.AttributeLoadPlan(attribute),
      );
      primitive.attributes.push(attribute);
    }
  }

  const targets = gltfPrimitive.targets;
  // Morph targets are disabled for classification models.
  if (defined(targets) && !loadForClassification) {
    for (let i = 0; i < targets.length; ++i) {
      primitive.morphTargets.push(
        loadMorphTarget(loader, targets[i], primitivePlan),
      );
    }
  }

  if (defined(gltfPrimitive.indices)) {
    const indices = loadIndices(loader, gltfPrimitive.indices, gltfPrimitive);
    if (defined(indices)) {
      primitivePlan.indicesPlan = new PrimitiveLoadPlan.IndicesLoadPlan(
        indices,
      );
      primitive.indices = indices;
    }
  }

  if (primitivePlan.needsOutlines) {
    loadOutlineTypedArrays(loader, primitivePlan);
  }

  // With the latest revision, feature IDs are defined in EXT_mesh_features
  // while EXT_structural_metadata is for defining property textures and
  // property mappings. In the legacy EXT_feature_metadata, these concepts
  // were all in one extension.
  const structuralMetadata = extensions.EXT_structural_metadata;
  const meshFeatures = extensions.EXT_mesh_features;
  const featureMetadataLegacy = extensions.EXT_feature_metadata;
  const hasFeatureMetadataLegacy = defined(featureMetadataLegacy);
  const gpmLocal = extensions.NGA_gpm_local;

  // Load feature Ids
  if (defined(meshFeatures)) {
    loadPrimitiveFeatures(loader, primitive, meshFeatures);
  } else if (hasFeatureMetadataLegacy) {
    loadPrimitiveFeaturesLegacy(loader, primitive, featureMetadataLegacy);
  }

  // Load structural metadata
  if (defined(structuralMetadata)) {
    loadPrimitiveMetadata(primitive, structuralMetadata);
  } else if (hasFeatureMetadataLegacy) {
    loadPrimitiveMetadataLegacy(loader, primitive, featureMetadataLegacy);
  }

  if (defined(gpmLocal)) {
    loadGpmExtension(primitive, gpmLocal);
  }

  const primitiveType = gltfPrimitive.mode;
  if (loadForClassification && primitiveType !== PrimitiveType.TRIANGLES) {
    throw new RuntimeError(
      "Only triangle meshes can be used for classification.",
    );
  }
  primitive.primitiveType = primitiveType;

  return primitive;
}

function loadPrimitiveOutline(loader, outlineExtension) {
  const accessorId = outlineExtension.indices;
  const accessor = loader.gltfJson.accessors[accessorId];
  const useQuaternion = false;
  return loadAccessor(loader, accessor, useQuaternion);
}

/**
 * @typedef {object} EXTMeshPolygonExtension
 * @property {number} count
 * @property {number} indicesOffsets
 * @property {number} [loopIndices]
 * @property {number} [loopIndicesOffsets]
 * @property {number} [triangleIndices]
 * @property {number} [triangleIndicesOffsets]
 */

/**
 * Load EXT_mesh_polygon.
 * @param {GltfLoader} loader
 * @param {object} gltfPrimitive
 * @param {EXTMeshPolygonExtension} polygonExtension
 * @returns {ModelComponents.Polygon}
 * @ignore
 */
function loadMeshPolygonExtension(loader, gltfPrimitive, polygonExtension) {
  const result = new Polygon();
  const accessors = loader.gltfJson.accessors;

  result.count = polygonExtension.count;

  // See ModelComponents.Polygon definition.
  if (gltfPrimitive.mode === PrimitiveType.LINE_LOOP) {
    result.loopIndices = loadAccessorTypedArray(
      loader,
      accessors[gltfPrimitive.indices],
    );
    result.loopIndicesOffsets = loadAccessorTypedArray(
      loader,
      accessors[polygonExtension.indicesOffsets],
    );
    result.triangleIndices = loadAccessorTypedArray(
      loader,
      accessors[polygonExtension.triangleIndices],
    );
    result.triangleIndicesOffsets = loadAccessorTypedArray(
      loader,
      accessors[polygonExtension.triangleIndicesOffsets],
    );
  } else if (gltfPrimitive.mode === PrimitiveType.TRIANGLES) {
    result.loopIndices = loadAccessorTypedArray(
      loader,
      accessors[polygonExtension.loopIndices],
    );
    result.loopIndicesOffsets = loadAccessorTypedArray(
      loader,
      accessors[polygonExtension.loopIndicesOffsets],
    );
    result.triangleIndices = loadAccessorTypedArray(
      loader,
      accessors[gltfPrimitive.indices],
    );
    result.triangleIndicesOffsets = loadAccessorTypedArray(
      loader,
      accessors[polygonExtension.indicesOffsets],
    );
  }

  return result;
}

/**
 * Load CESIUM_mesh_vector.
 * @param {GltfLoader} loader
 * @param {*} meshVectorExtension
 * @returns {ModelComponents.Vector}
 * @ignore
 * @deprecated
 */
function loadMeshVectorExtension(loader, meshVectorExtension) {
  if (!defined(meshVectorExtension)) {
    return undefined;
  }

  const result = new Vector();
  result.vector = meshVectorExtension.vector;
  result.count = meshVectorExtension.count;

  const accessors = loader.gltfJson.accessors;
  function loadVectorAccessor(accessorId, name) {
    if (!defined(accessorId)) {
      return undefined;
    }
    return loadAccessor(loader, accessors[accessorId]);
  }

  result.polygonAttributeOffsets = loadVectorAccessor(
    meshVectorExtension.polygonAttributeOffsets,
    "polygonAttributeOffsets",
  );
  result.polygonHoleCounts = loadVectorAccessor(
    meshVectorExtension.polygonHoleCounts,
    "polygonHoleCounts",
  );
  result.polygonHoleOffsets = loadVectorAccessor(
    meshVectorExtension.polygonHoleOffsets,
    "polygonHoleOffsets",
  );
  result.polygonIndicesOffsets = loadVectorAccessor(
    meshVectorExtension.polygonIndicesOffsets,
    "polygonIndicesOffsets",
  );

  return result;
}

// For EXT_mesh_features
function loadPrimitiveFeatures(loader, primitive, meshFeaturesExtension) {
  let featureIdsArray;
  if (
    defined(meshFeaturesExtension) &&
    defined(meshFeaturesExtension.featureIds)
  ) {
    featureIdsArray = meshFeaturesExtension.featureIds;
  } else {
    featureIdsArray = [];
  }

  for (let i = 0; i < featureIdsArray.length; i++) {
    const featureIds = featureIdsArray[i];
    const label = `featureId_${i}`;

    let featureIdComponent;
    if (defined(featureIds.texture)) {
      featureIdComponent = loadFeatureIdTexture(loader, featureIds, label);
    } else if (defined(featureIds.attribute)) {
      featureIdComponent = loadFeatureIdAttribute(featureIds, label);
    } else {
      // default to vertex ID, in other words an implicit range with
      // offset: 0, repeat: 1
      featureIdComponent = loadDefaultFeatureIds(featureIds, label);
    }

    primitive.featureIds.push(featureIdComponent);
  }
}

// For EXT_feature_metadata
function loadPrimitiveFeaturesLegacy(loader, primitive, metadataExtension) {
  // For looking up the featureCount for each set of feature IDs
  const { featureTables } = loader.gltfJson.extensions.EXT_feature_metadata;

  let nextFeatureIdIndex = 0;

  // Feature ID Attributes
  const featureIdAttributes = metadataExtension.featureIdAttributes;
  if (defined(featureIdAttributes)) {
    for (let i = 0; i < featureIdAttributes.length; ++i) {
      const featureIdAttribute = featureIdAttributes[i];
      const featureTableId = featureIdAttribute.featureTable;
      const propertyTableId =
        loader._sortedPropertyTableIds.indexOf(featureTableId);
      const featureCount = featureTables[featureTableId].count;
      const label = `featureId_${nextFeatureIdIndex}`;
      nextFeatureIdIndex++;

      let featureIdComponent;
      if (defined(featureIdAttribute.featureIds.attribute)) {
        featureIdComponent = loadFeatureIdAttributeLegacy(
          featureIdAttribute,
          propertyTableId,
          featureCount,
          label,
        );
      } else {
        featureIdComponent = loadFeatureIdImplicitRangeLegacy(
          featureIdAttribute,
          propertyTableId,
          featureCount,
          label,
        );
      }
      primitive.featureIds.push(featureIdComponent);
    }
  }

  // Feature ID Textures
  const featureIdTextures = metadataExtension.featureIdTextures;
  if (defined(featureIdTextures)) {
    for (let i = 0; i < featureIdTextures.length; ++i) {
      const featureIdTexture = featureIdTextures[i];
      const featureTableId = featureIdTexture.featureTable;
      const propertyTableId =
        loader._sortedPropertyTableIds.indexOf(featureTableId);
      const featureCount = featureTables[featureTableId].count;
      const featureIdLabel = `featureId_${nextFeatureIdIndex}`;
      nextFeatureIdIndex++;

      const featureIdComponent = loadFeatureIdTextureLegacy(
        loader,
        featureIdTexture,
        propertyTableId,
        featureCount,
        featureIdLabel,
      );
      // Feature ID textures are added after feature ID attributes in the list
      primitive.featureIds.push(featureIdComponent);
    }
  }
}

// For primitive-level EXT_structural_metadata
function loadPrimitiveMetadata(primitive, structuralMetadataExtension) {
  if (!defined(structuralMetadataExtension)) {
    return;
  }
  const { propertyTextures, propertyAttributes } = structuralMetadataExtension;

  if (defined(propertyTextures)) {
    primitive.propertyTextureIds = propertyTextures;
  }

  if (defined(propertyAttributes)) {
    primitive.propertyAttributeIds = propertyAttributes;
  }
}

// For EXT_feature_metadata
function loadPrimitiveMetadataLegacy(loader, primitive, metadataExtension) {
  // Feature Textures
  if (defined(metadataExtension.featureTextures)) {
    // feature textures are now identified by an integer index. To convert the
    // string IDs to integers, find their place in the sorted list of feature
    // table names
    primitive.propertyTextureIds = metadataExtension.featureTextures.map(
      function (id) {
        return loader._sortedFeatureTextureIds.indexOf(id);
      },
    );
  }
}

function loadGpmExtension(primitive, gpmLocal) {
  const ppeTextures = gpmLocal.ppeTextures ?? [];
  for (let i = 0; i < ppeTextures.length; i++) {
    primitive.propertyTextureIds.push(i);
  }
}

function loadInstances(loader, nodeExtensions) {
  const instancingExtension = nodeExtensions.EXT_mesh_gpu_instancing;

  const instances = new Instances();
  const attributes = instancingExtension.attributes;
  if (defined(attributes)) {
    for (const semantic in attributes) {
      if (!attributes.hasOwnProperty(semantic)) {
        continue;
      }
      const accessorId = attributes[semantic];
      const semanticInfo = getSemanticInfo(
        loader,
        InstanceAttributeSemantic,
        semantic,
      );
      // Don't pass in primitive or draco object since instanced attributes can't be draco compressed
      instances.attributes.push(
        loadAttribute(loader, accessorId, semanticInfo),
      );
    }
  }

  const instancingExtExtensions =
    instancingExtension.extensions ?? Frozen.EMPTY_OBJECT;
  const instanceFeatures = nodeExtensions.EXT_instance_features;
  const featureMetadataLegacy = instancingExtExtensions.EXT_feature_metadata;

  if (defined(instanceFeatures)) {
    loadInstanceFeatures(instances, instanceFeatures);
  } else if (defined(featureMetadataLegacy)) {
    loadInstanceFeaturesLegacy(
      loader.gltfJson,
      instances,
      featureMetadataLegacy,
      loader._sortedPropertyTableIds,
    );
  }

  return instances;
}

// For EXT_mesh_features
function loadInstanceFeatures(instances, instanceFeaturesExtension) {
  // feature IDs are required in EXT_instance_features
  const featureIdsArray = instanceFeaturesExtension.featureIds;

  for (let i = 0; i < featureIdsArray.length; i++) {
    const featureIds = featureIdsArray[i];
    const label = `instanceFeatureId_${i}`;

    let featureIdComponent;
    if (defined(featureIds.attribute)) {
      featureIdComponent = loadFeatureIdAttribute(featureIds, label);
    } else {
      // in EXT_instance_features, the default is to assign IDs by instance
      // ID. This can be expressed with offset: 0, repeat: 1
      featureIdComponent = loadDefaultFeatureIds(featureIds, label);
    }

    instances.featureIds.push(featureIdComponent);
  }
}

// For backwards-compatibility with EXT_feature_metadata
function loadInstanceFeaturesLegacy(
  gltf,
  instances,
  metadataExtension,
  sortedPropertyTableIds,
) {
  // For looking up the featureCount for each set of feature IDs
  const featureTables = gltf.extensions.EXT_feature_metadata.featureTables;

  const featureIdAttributes = metadataExtension.featureIdAttributes;
  if (defined(featureIdAttributes)) {
    for (let i = 0; i < featureIdAttributes.length; ++i) {
      const featureIdAttribute = featureIdAttributes[i];
      const featureTableId = featureIdAttribute.featureTable;
      const propertyTableId = sortedPropertyTableIds.indexOf(featureTableId);
      const featureCount = featureTables[featureTableId].count;
      const label = `instanceFeatureId_${i}`;

      let featureIdComponent;
      if (defined(featureIdAttribute.featureIds.attribute)) {
        featureIdComponent = loadFeatureIdAttributeLegacy(
          featureIdAttribute,
          propertyTableId,
          featureCount,
          label,
        );
      } else {
        featureIdComponent = loadFeatureIdImplicitRangeLegacy(
          featureIdAttribute,
          propertyTableId,
          featureCount,
          label,
        );
      }
      instances.featureIds.push(featureIdComponent);
    }
  }
}

/**
 * Load resources associated with one node from a glTF JSON
 * @param {GltfLoader} loader
 * @param {object} gltfNode An entry from the <code>.nodes</code> array in the glTF JSON
 * @returns {ModelComponents.Node}
 * @private
 */
function loadNode(loader, gltfNode) {
  const node = new Node();

  node.name = gltfNode.name;

  node.matrix = fromArray(Matrix4, gltfNode.matrix);
  node.translation = fromArray(Cartesian3, gltfNode.translation);
  node.rotation = fromArray(Quaternion, gltfNode.rotation);
  node.scale = fromArray(Cartesian3, gltfNode.scale);

  const nodeExtensions = gltfNode.extensions ?? Frozen.EMPTY_OBJECT;
  const instancingExtension = nodeExtensions.EXT_mesh_gpu_instancing;
  const articulationsExtension = nodeExtensions.AGI_articulations;
  const meshVectorExtension = nodeExtensions.CESIUM_mesh_vector;
  const voxelsExtension = nodeExtensions.EXT_voxels;

  if (defined(instancingExtension)) {
    if (loader._loadForClassification) {
      throw new RuntimeError(
        "Models with the EXT_mesh_gpu_instancing extension cannot be used for classification.",
      );
    }
    node.instances = loadInstances(loader, nodeExtensions);
  }

  if (defined(articulationsExtension)) {
    node.articulationName = articulationsExtension.articulationName;
  }

  if (defined(meshVectorExtension)) {
    node.meshVector = meshVectorExtension;
  }

  node.nodeVisibility = nodeExtensions.KHR_node_visibility;

  // EXT_voxels defines its attributes and extensions the same way a primitive does.
  if (defined(voxelsExtension)) {
    node.primitives.push(loadPrimitive(loader, voxelsExtension));
  }

  const meshId = gltfNode.mesh;
  if (defined(meshId)) {
    const mesh = loader.gltfJson.meshes[meshId];
    const primitives = getMeshPrimitives(mesh);
    for (let i = 0; i < primitives.length; ++i) {
      node.primitives.push(loadPrimitive(loader, primitives[i]));
    }

    // If the node has no weights array, it will look for the weights array provided
    // by the mesh. If both are undefined, it will default to an array of zero weights.
    const morphWeights = gltfNode.weights ?? mesh.weights;
    const targets = node.primitives[0].morphTargets;

    // Since meshes are not stored as separate components, the mesh weights will still
    // be stored at the node level.
    node.morphWeights = defined(morphWeights)
      ? morphWeights.slice()
      : new Array(targets.length).fill(0.0);
  }

  return node;
}

/**
 * Load resources associated with the nodes in a glTF JSON
 * @param {GltfLoader} loader
 * @returns {ModelComponents.Node[]}
 * @private
 */
function loadNodes(loader) {
  const nodeJsons = loader.gltfJson.nodes;
  if (!defined(nodeJsons)) {
    return [];
  }

  const loadedNodes = nodeJsons.map(function (nodeJson, i) {
    const node = loadNode(loader, nodeJson);
    node.index = i;
    return node;
  });

  for (let i = 0; i < loadedNodes.length; ++i) {
    const childrenNodeIds = nodeJsons[i].children;
    if (defined(childrenNodeIds)) {
      for (let j = 0; j < childrenNodeIds.length; ++j) {
        loadedNodes[i].children.push(loadedNodes[childrenNodeIds[j]]);
      }
    }
  }

  return loadedNodes;
}

function loadSkin(loader, gltfSkin, nodes) {
  const skin = new Skin();

  const jointIds = gltfSkin.joints;
  skin.joints = jointIds.map((jointId) => nodes[jointId]);

  const inverseBindMatricesAccessorId = gltfSkin.inverseBindMatrices;
  if (defined(inverseBindMatricesAccessorId)) {
    const accessor = loader.gltfJson.accessors[inverseBindMatricesAccessorId];
    skin.inverseBindMatrices = loadAccessor(loader, accessor);
  } else {
    skin.inverseBindMatrices = new Array(jointIds.length).fill(
      Matrix4.IDENTITY,
    );
  }

  return skin;
}

function loadSkins(loader, nodes) {
  const skinJsons = loader.gltfJson.skins;

  // Skins are disabled for classification models.
  if (loader._loadForClassification || !defined(skinJsons)) {
    return [];
  }

  const loadedSkins = skinJsons.map(function (skinJson, i) {
    const skin = loadSkin(loader, skinJson, nodes);
    skin.index = i;
    return skin;
  });

  const nodeJsons = loader.gltfJson.nodes;
  for (let i = 0; i < nodes.length; ++i) {
    const skinId = nodeJsons[i].skin;
    if (defined(skinId)) {
      nodes[i].skin = loadedSkins[skinId];
    }
  }

  return loadedSkins;
}

async function loadStructuralMetadata(loader, extension, extensionLegacy) {
  const structuralMetadataLoader = new GltfStructuralMetadataLoader({
    gltf: loader.gltfJson,
    extension: extension,
    extensionLegacy: extensionLegacy,
    gltfResource: loader._gltfResource,
    baseResource: loader._baseResource,
  });
  loader._structuralMetadataLoader = structuralMetadataLoader;
  return structuralMetadataLoader.load();
}

async function loadMeshPrimitiveGpm(loader, gltf, extension) {
  const meshPrimitiveGpmLoader = new GltfMeshPrimitiveGpmLoader({
    gltf: gltf,
    extension: extension,
    gltfResource: loader._gltfResource,
    baseResource: loader._baseResource,
  });
  loader._meshPrimitiveGpmLoader = meshPrimitiveGpmLoader;
  return meshPrimitiveGpmLoader.load();
}

function loadAnimationSampler(loader, gltfSampler) {
  const animationSampler = new AnimationSampler();
  const accessors = loader.gltfJson.accessors;

  const inputAccessor = accessors[gltfSampler.input];
  animationSampler.input = loadAccessor(loader, inputAccessor);

  const gltfInterpolation = gltfSampler.interpolation;
  animationSampler.interpolation =
    InterpolationType[gltfInterpolation] ?? InterpolationType.LINEAR;

  const outputAccessor = accessors[gltfSampler.output];
  animationSampler.output = loadAccessor(loader, outputAccessor, true);

  return animationSampler;
}

function loadAnimationTarget(gltfTarget, nodes) {
  const animationTarget = new AnimationTarget();

  const nodeIndex = gltfTarget.node;
  // If the node isn't defined, the animation channel should be ignored.
  // It's easiest to signal this by returning undefined.
  if (!defined(nodeIndex)) {
    return undefined;
  }

  animationTarget.node = nodes[nodeIndex];

  const path = gltfTarget.path.toUpperCase();
  animationTarget.path = AnimatedPropertyType[path];

  return animationTarget;
}

function loadAnimationChannel(gltfChannel, samplers, nodes) {
  const animationChannel = new AnimationChannel();

  const samplerIndex = gltfChannel.sampler;
  animationChannel.sampler = samplers[samplerIndex];
  animationChannel.target = loadAnimationTarget(gltfChannel.target, nodes);

  return animationChannel;
}

function loadAnimation(loader, animationJson, nodes) {
  const animation = new Animation();
  animation.name = animationJson.name;

  const samplers = animationJson.samplers.map(function (samplerJson, i) {
    const sampler = loadAnimationSampler(loader, samplerJson);
    sampler.index = i;
    return sampler;
  });

  const channels = animationJson.channels.map(function (channelJson) {
    return loadAnimationChannel(channelJson, samplers, nodes);
  });

  animation.samplers = samplers;
  animation.channels = channels;

  return animation;
}

function loadAnimations(loader, nodes) {
  const animationJsons = loader.gltfJson.animations;

  // Animations are disabled for classification models.
  if (loader._loadForClassification || !defined(animationJsons)) {
    return [];
  }

  const animations = animationJsons.map(function (animationJson, i) {
    const animation = loadAnimation(loader, animationJson, nodes);
    animation.index = i;
    return animation;
  });

  return animations;
}

function loadArticulationStage(gltfStage) {
  const stage = new ArticulationStage();
  stage.name = gltfStage.name;

  const type = gltfStage.type.toUpperCase();
  stage.type = ArticulationStageType[type];

  stage.minimumValue = gltfStage.minimumValue;
  stage.maximumValue = gltfStage.maximumValue;
  stage.initialValue = gltfStage.initialValue;

  return stage;
}

function loadArticulation(articulationJson) {
  const articulation = new Articulation();
  articulation.name = articulationJson.name;
  articulation.stages = articulationJson.stages.map(loadArticulationStage);
  return articulation;
}

function loadArticulations(gltf) {
  const extensions = gltf.extensions ?? Frozen.EMPTY_OBJECT;
  const articulationJsons = extensions.AGI_articulations?.articulations;
  if (!defined(articulationJsons)) {
    return [];
  }
  return articulationJsons.map(loadArticulation);
}

function getSceneNodeIds(gltf) {
  let nodesIds;
  if (defined(gltf.scenes) && defined(gltf.scene)) {
    nodesIds = gltf.scenes[gltf.scene].nodes;
  }
  nodesIds = nodesIds ?? gltf.nodes;
  nodesIds = defined(nodesIds) ? nodesIds : [];
  return nodesIds;
}

function loadScene(gltf, nodes) {
  const scene = new Scene();
  const sceneNodeIds = getSceneNodeIds(gltf);
  scene.nodes = sceneNodeIds.map(function (sceneNodeId) {
    return nodes[sceneNodeId];
  });
  return scene;
}

const scratchCenter = new Cartesian3();

/**
 * Parses the glTF into the component tree. The loaders of attributes, indices,
 * and textures are only added to the tree. Other values that the tree needs,
 * such as metadata and animations, start loading, and their promises are added
 * to <code>_loaderPromises</code>.
 *
 * @param {GltfLoader} loader
 * @private
 */
function parse(loader) {
  const gltf = loader.gltfJson;
  const extensions = gltf.extensions ?? Frozen.EMPTY_OBJECT;
  const structuralMetadataExtension = extensions.EXT_structural_metadata;
  const featureMetadataExtensionLegacy = extensions.EXT_feature_metadata;
  const cesiumRtcExtension = extensions.CESIUM_RTC;

  if (defined(featureMetadataExtensionLegacy)) {
    // If the old EXT_feature_metadata extension is present, sort the IDs of the
    // feature tables and feature textures so we don't have to do this once
    // per primitive.
    //
    // This must run before loadNodes so these IDs are available when
    // attributes are processed.
    const featureTables = featureMetadataExtensionLegacy.featureTables;
    const featureTextures = featureMetadataExtensionLegacy.featureTextures;
    const allPropertyTableIds = defined(featureTables) ? featureTables : [];
    const allFeatureTextureIds = defined(featureTextures)
      ? featureTextures
      : [];
    loader._sortedPropertyTableIds = Object.keys(allPropertyTableIds).sort();
    loader._sortedFeatureTextureIds = Object.keys(allFeatureTextureIds).sort();
  }

  const nodes = loadNodes(loader);
  const skins = loadSkins(loader, nodes);
  const animations = loadAnimations(loader, nodes);
  const articulations = loadArticulations(gltf);
  const scene = loadScene(gltf, nodes);

  const components = new Components();
  const asset = new Asset();
  const copyright = gltf.asset.copyright;
  if (defined(copyright)) {
    const credits = copyright.split(";").map(function (string) {
      return new Credit(string.trim());
    });
    asset.credits = credits;
  }

  components.asset = asset;
  components.scene = scene;
  components.nodes = nodes;
  components.skins = skins;
  components.animations = animations;
  components.articulations = articulations;
  components.upAxis = loader._upAxis;
  components.forwardAxis = loader._forwardAxis;

  if (defined(cesiumRtcExtension)) {
    // CESIUM_RTC is almost always WGS84 coordinates so no axis conversion needed
    const center = Cartesian3.fromArray(
      cesiumRtcExtension.center,
      0,
      scratchCenter,
    );
    components.transform = Matrix4.fromTranslation(
      center,
      components.transform,
    );
  }

  loader._components = components;

  // Load structural metadata (property tables and property textures)
  if (
    defined(structuralMetadataExtension) ||
    defined(featureMetadataExtensionLegacy)
  ) {
    const promise = loadStructuralMetadata(
      loader,
      structuralMetadataExtension,
      featureMetadataExtensionLegacy,
    );
    loader._loaderPromises.push(promise);
  }

  // Load NGA_gpm_local from root object
  const gpmExtension = extensions.NGA_gpm_local;
  if (defined(gpmExtension)) {
    const gltfGpmLocal = GltfGpmLoader.load(gpmExtension);
    loader._components.extensions["NGA_gpm_local"] = gltfGpmLocal;
  }

  // Load NGA_gpm_local from mesh primitives
  const meshes = gltf.meshes;
  if (defined(meshes)) {
    for (const mesh of meshes) {
      const primitives = mesh.primitives;
      if (defined(primitives)) {
        for (const primitive of primitives) {
          const primitiveExtensions = primitive.extensions;
          if (defined(primitiveExtensions)) {
            const meshPrimitiveGpmExtension = primitiveExtensions.NGA_gpm_local;
            if (defined(meshPrimitiveGpmExtension)) {
              const promise = loadMeshPrimitiveGpm(
                loader,
                gltf,
                meshPrimitiveGpmExtension,
              );
              loader._loaderPromises.push(promise);
            }
          }
        }
      }
    }
  }

  if (
    defined(loader._structuralMetadataLoader) &&
    defined(loader._meshPrimitiveGpmLoader)
  ) {
    GltfLoader._oneTimeWarning(
      "structural-metadata-gpm",
      "The model defines both the 'EXT_structural_metadata' extension and the " +
        "'NGA_gpm_local' extension. The data from the 'EXT_structural_metadata' " +
        "extension will be replaced with the data from the 'NGA_gpm_local' extension, " +
        "and will no longer be available for styling and picking.",
    );
  }
}

function unloadTextures(loader) {
  const textureLoaders = loader._textureLoaders;
  for (let i = 0; i < textureLoaders.length; ++i) {
    textureLoaders[i] =
      !textureLoaders[i].isDestroyed() &&
      ResourceCache.unload(textureLoaders[i]);
  }
  loader._textureLoaders.length = 0;
  loader._failedTextureLoaders.clear();
}

function unloadImageLoaders(loader) {
  for (const imageLoader of loader._imageLoaders) {
    if (!imageLoader.isDestroyed()) {
      ResourceCache.unload(imageLoader);
    }
  }
  loader._imageLoaders.length = 0;
}

function unloadBufferViewLoaders(loader) {
  const bufferViewLoaders = loader._bufferViewLoaders;
  for (let i = 0; i < bufferViewLoaders.length; ++i) {
    bufferViewLoaders[i] =
      !bufferViewLoaders[i].isDestroyed() &&
      ResourceCache.unload(bufferViewLoaders[i]);
  }
  loader._bufferViewLoaders.length = 0;
}

function unloadDataLoaders(loader) {
  const dataLoaders = loader._dataLoaders;
  for (let i = 0; i < dataLoaders.length; ++i) {
    if (!dataLoaders[i].isDestroyed()) {
      ResourceCache.unload(dataLoaders[i]);
    }
  }
  loader._dataLoaders.length = 0;
}

function unloadGeometry(loader) {
  const geometryLoaders = loader._geometryLoaders;
  for (let i = 0; i < geometryLoaders.length; ++i) {
    geometryLoaders[i] =
      !geometryLoaders[i].isDestroyed() &&
      ResourceCache.unload(geometryLoaders[i]);
  }
  loader._geometryLoaders.length = 0;
}

function unloadGeneratedAttributes(loader) {
  const buffers = loader._postProcessBuffers;
  for (let i = 0; i < buffers.length; i++) {
    const buffer = buffers[i];
    if (!buffer.isDestroyed()) {
      buffer.destroy();
    }
  }
  buffers.length = 0;
}

function unloadMetadataTextures(loader) {
  for (const { textureLoader } of loader._metadataTextures) {
    if (!textureLoader.isDestroyed()) {
      ResourceCache.unload(textureLoader);
    }
  }
  loader._metadataTextures.length = 0;
}

function unloadStructuralMetadata(loader) {
  if (
    defined(loader._structuralMetadataLoader) &&
    !loader._structuralMetadataLoader.isDestroyed()
  ) {
    loader._structuralMetadataLoader.destroy();
    loader._structuralMetadataLoader = undefined;
  }
}

function unloadMeshPrimitiveGpm(loader) {
  if (
    defined(loader._meshPrimitiveGpmLoader) &&
    !loader._meshPrimitiveGpmLoader.isDestroyed()
  ) {
    loader._meshPrimitiveGpmLoader.destroy();
    loader._meshPrimitiveGpmLoader = undefined;
  }
}

// Exposed for testing
GltfLoader._oneTimeWarning = oneTimeWarning;

export default GltfLoader;
