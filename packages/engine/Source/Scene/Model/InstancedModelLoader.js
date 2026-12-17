import {
  AttributeType,
  BoundingSphere,
  Cartesian3,
  Check,
  ComponentDatatype,
  Matrix3,
  Matrix4,
  Quaternion,
  defined,
} from "@cesium/core";
import GltfLoader from "../GltfLoader.js";
import InstanceAttributeSemantic from "../InstanceAttributeSemantic.js";
import ModelComponents from "../ModelComponents.js";
import ResourceLoader from "../ResourceLoader.js";
import VertexAttributeSemantic from "../VertexAttributeSemantic.js";
import ModelUtility from "./ModelUtility.js";

const Attribute = ModelComponents.Attribute;
const Instances = ModelComponents.Instances;

/**
 * Loads a glTF and instances it with world-space transforms supplied at
 * runtime, the same way {@link I3dmLoader} instances the glTF of an i3dm.
 * <p>
 * Implements the {@link ResourceLoader} interface.
 * </p>
 *
 * @private
 */
class InstancedModelLoader extends ResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {Matrix4[]} options.instanceTransforms The world-space transform of each instance.
   * @param {Array<number|undefined>} [options.instanceSizes] The largest dimension of each instance's bounding box, in meters, before its transform applies. Instances without a size keep the model's own units.
   * @param {object} options.gltfLoaderOptions Options for the {@link GltfLoader}.
   */
  constructor(options) {
    super();

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object(
      "options.instanceTransforms",
      options.instanceTransforms,
    );
    Check.typeOf.object("options.gltfLoaderOptions", options.gltfLoaderOptions);
    //>>includeEnd('debug');

    this._instanceTransforms = options.instanceTransforms;
    this._instanceSizes = options.instanceSizes;
    this._gltfLoader = new GltfLoader(options.gltfLoaderOptions);
    this._components = undefined;
    this._unloaded = false;
  }

  /**
   * The cache key of the resource.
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
   * @type {ModelComponents.Components}
   * @readonly
   * @private
   */
  get components() {
    return this._components;
  }

  /**
   * Returns true if textures are loaded separately from the other glTF resources.
   *
   * @type {boolean}
   * @readonly
   * @private
   */
  get incrementallyLoadTextures() {
    return this._gltfLoader.incrementallyLoadTextures;
  }

  /**
   * true if textures are loaded, useful when incrementallyLoadTextures is true
   *
   * @type {boolean}
   * @readonly
   * @private
   */
  get texturesLoaded() {
    return this._gltfLoader.texturesLoaded;
  }

  /**
   * Loads the resource.
   * @returns {Promise<InstancedModelLoader>} A promise which resolves to the loader when the resource loading is completed.
   * @private
   */
  async load() {
    await this._gltfLoader.load();
    return this;
  }

  /**
   * Processes the resource until it becomes ready.
   *
   * @param {FrameState} frameState The frame state.
   * @returns {boolean} true once all resources are ready.
   * @private
   */
  process(frameState) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("frameState", frameState);
    //>>includeEnd('debug');

    if (!this._gltfLoader.process(frameState)) {
      return false;
    }

    if (!defined(this._components)) {
      const components = this._gltfLoader.components;
      if (defined(this._instanceSizes)) {
        applyInstanceSizes(
          components,
          this._instanceTransforms,
          this._instanceSizes,
        );
      }
      addInstances(components, this._instanceTransforms);
      this._components = components;
      this._instanceTransforms = undefined;
      this._instanceSizes = undefined;
    }

    return true;
  }

  /**
   * Returns whether the resource has been unloaded.
   * @private
   */
  isUnloaded() {
    return this._unloaded;
  }

  /**
   * Unloads the resource.
   * @private
   */
  unload() {
    this._gltfLoader.unload();
    this._components = undefined;
    this._instanceTransforms = undefined;
    this._instanceSizes = undefined;
    this._unloaded = true;
  }
}

const scratchTranslation = new Cartesian3();
const scratchRotation = new Matrix3();
const scratchQuaternion = new Quaternion();
const scratchScale = new Cartesian3();
const scratchCorner = new Cartesian3();

/**
 * Scales each instance with a size so that the largest dimension of the
 * model's bounding box is that size.
 *
 * @param {ModelComponents.Components} components
 * @param {Matrix4[]} transforms
 * @param {Array<number|undefined>} sizes
 * @private
 */
function applyInstanceSizes(components, transforms, sizes) {
  const min = new Cartesian3(
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  );
  const max = Cartesian3.negate(min, new Cartesian3());
  const rootNodes = components.scene.nodes;
  for (let i = 0; i < rootNodes.length; i++) {
    expandByNode(rootNodes[i], components.transform, min, max);
  }

  // The axis correction only permutes axes, so it does not change the largest dimension.
  const largestDimension = Math.max(
    max.x - min.x,
    max.y - min.y,
    max.z - min.z,
  );
  if (!(largestDimension > 0.0)) {
    return;
  }

  for (let i = 0; i < transforms.length; i++) {
    const size = sizes[i];
    if (defined(size)) {
      Matrix4.multiplyByUniformScale(
        transforms[i],
        size / largestDimension,
        transforms[i],
      );
    }
  }
}

/**
 * Expands a box by the positions of a node's primitives and its descendants.
 *
 * @param {ModelComponents.Node} node
 * @param {Matrix4} parentTransform
 * @param {Cartesian3} min
 * @param {Cartesian3} max
 * @private
 */
function expandByNode(node, parentTransform, min, max) {
  const transform = Matrix4.multiplyTransformation(
    parentTransform,
    ModelUtility.getNodeTransform(node),
    new Matrix4(),
  );

  for (let i = 0; i < node.primitives.length; i++) {
    const position = ModelUtility.getAttributeBySemantic(
      node.primitives[i],
      VertexAttributeSemantic.POSITION,
    );
    for (let corner = 0; corner < 8; corner++) {
      scratchCorner.x = corner & 1 ? position.max.x : position.min.x;
      scratchCorner.y = corner & 2 ? position.max.y : position.min.y;
      scratchCorner.z = corner & 4 ? position.max.z : position.min.z;
      Matrix4.multiplyByPoint(transform, scratchCorner, scratchCorner);
      Cartesian3.minimumByComponent(min, scratchCorner, min);
      Cartesian3.maximumByComponent(max, scratchCorner, max);
    }
  }

  for (let i = 0; i < node.children.length; i++) {
    expandByNode(node.children[i], transform, min, max);
  }
}

function addInstances(components, transforms) {
  const count = transforms.length;
  const componentTransform = components.transform;

  const translations = new Array(count);
  for (let i = 0; i < count; i++) {
    // The glTF's own transform, e.g. CESIUM_RTC, applies inside each instance.
    Matrix4.multiplyTransformation(
      transforms[i],
      componentTransform,
      transforms[i],
    );
    translations[i] = Matrix4.getTranslation(transforms[i], new Cartesian3());
  }

  // Translations are stored relative to their center to preserve 32-bit precision.
  const center = BoundingSphere.fromPoints(translations).center;

  const translationTypedArray = new Float32Array(count * 3);
  const rotationTypedArray = new Float32Array(count * 4);
  const scaleTypedArray = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const transform = transforms[i];

    const translation = Cartesian3.subtract(
      translations[i],
      center,
      scratchTranslation,
    );
    Cartesian3.pack(translation, translationTypedArray, i * 3);

    const rotation = Quaternion.fromRotationMatrix(
      Matrix4.getRotation(transform, scratchRotation),
      scratchQuaternion,
    );
    Quaternion.pack(rotation, rotationTypedArray, i * 4);

    const scale = Matrix4.getScale(transform, scratchScale);
    Cartesian3.pack(scale, scaleTypedArray, i * 3);
  }

  components.transform = Matrix4.fromTranslation(center, componentTransform);

  const nodes = components.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.primitives.length === 0) {
      continue;
    }

    // Each node needs its own attributes, since the pipeline releases their typed arrays.
    const instances = new Instances();
    instances.transformInWorldSpace = true;
    instances.attributes.push(
      createAttribute(
        InstanceAttributeSemantic.TRANSLATION,
        AttributeType.VEC3,
        translationTypedArray,
        count,
      ),
      createAttribute(
        InstanceAttributeSemantic.ROTATION,
        AttributeType.VEC4,
        rotationTypedArray,
        count,
      ),
      createAttribute(
        InstanceAttributeSemantic.SCALE,
        AttributeType.VEC3,
        scaleTypedArray,
        count,
      ),
    );
    node.instances = instances;
  }
}

function createAttribute(semantic, type, typedArray, count) {
  const attribute = new Attribute();
  attribute.semantic = semantic;
  attribute.componentDatatype = ComponentDatatype.FLOAT;
  attribute.type = type;
  attribute.count = count;
  attribute.typedArray = typedArray;
  return attribute;
}

export default InstancedModelLoader;
