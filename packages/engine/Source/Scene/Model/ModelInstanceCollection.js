// @ts-check

import {
  Cartesian3,
  Check,
  DeveloperError,
  Event,
  Frozen,
  Matrix3,
  Matrix4,
  defined,
  destroyObject,
} from "@cesium/core";
import Credit from "../../Core/Credit.js";
import Resource from "../../Core/Resource.js";
import InstancedModelLoader from "./InstancedModelLoader.js";
import Model from "./Model.js";
import ModelType from "./ModelType.js";
import ModelUtility from "./ModelUtility.js";

/** @import { BoundingSphere } from "@cesium/core"; */
/** @import Axis from "../Axis.js"; */

const scratchRotationScale = new Matrix3();
const scratchTransform = new Matrix4();
const scratchTranslation = new Cartesian3();
const scratchScale = new Cartesian3();

/**
 * <div class="notice">
 * To construct a ModelInstanceCollection, call {@link ModelInstanceCollection.fromGltfAsync}. Do not call the constructor directly.
 * </div>
 * Draws many copies of one glTF model with GPU instancing. The model's
 * geometry and textures are loaded once and shared by every instance.
 * <p>
 * Only {@link SceneMode.SCENE3D} is supported. In 2D and Columbus view, instances are not positioned accurately.
 * </p>
 *
 * @internalConstructor
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 *
 * @see ModelInstanceCollection.fromGltfAsync
 */
class ModelInstanceCollection {
  /**
   * @privateParam {Model} model The instanced model.
   * @privateParam {Matrix4[]} modelMatrices The model matrix of each instance.
   */
  constructor(
    /** @type {Model} */ model,
    /** @type {Matrix4[]} */ modelMatrices,
  ) {
    // Requires Model conversion to ES6 class.
    this._model = /** @type {*} */ (model);
    this._modelMatrices = modelMatrices;
    this._modelMatricesDirty = false;
    /** @type {Float32Array|undefined} */
    this._transformsTypedArray = undefined;
    this._readyEvent = new Event();

    this._model.readyEvent.addEventListener(() => {
      this._readyEvent.raiseEvent(this);
    });
  }

  /**
   * Determines if the instances will be shown.
   *
   * @type {boolean}
   * @default true
   */
  get show() {
    return this._model.show;
  }

  set show(value) {
    this._model.show = value;
  }

  /**
   * The number of instances in the collection.
   *
   * @type {number}
   * @readonly
   */
  get length() {
    return this._modelMatrices.length;
  }

  /**
   * When <code>true</code>, the collection is ready to render, i.e., the
   * external binary, image, and shader files were downloaded and the WebGL
   * resources were created.
   *
   * @type {boolean}
   * @readonly
   * @default false
   */
  get ready() {
    return this._model.ready;
  }

  /**
   * Gets an event that is raised when the collection is loaded and ready for
   * rendering.
   *
   * @type {Event<function(ModelInstanceCollection): void>}
   * @readonly
   */
  get readyEvent() {
    return this._readyEvent;
  }

  /**
   * Gets an event that is raised when the collection encounters an
   * asynchronous loading or rendering error. Event listeners are passed the
   * error.
   *
   * @type {Event}
   * @readonly
   */
  get errorEvent() {
    return this._model.errorEvent;
  }

  /**
   * The bounding sphere of all instances, in world coordinates.
   *
   * @type {BoundingSphere}
   * @readonly
   *
   * @exception {DeveloperError} The collection is not loaded. Use ModelInstanceCollection.readyEvent or wait for ModelInstanceCollection.ready to be true.
   */
  get boundingSphere() {
    return this._model.boundingSphere;
  }

  /**
   * Gets the model matrix of an instance.
   *
   * @param {number} index The index of the instance.
   * @param {Matrix4} [result] The object onto which to store the result.
   * @returns {Matrix4} The modified result parameter or a new Matrix4 instance if one was not provided.
   */
  getModelMatrix(index, result) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.number.greaterThanOrEquals("index", index, 0);
    Check.typeOf.number.lessThan("index", index, this.length);
    //>>includeEnd('debug');

    return Matrix4.clone(this._modelMatrices[index], result);
  }

  /**
   * Sets the model matrix of an instance without reloading the model.
   *
   * @param {number} index The index of the instance.
   * @param {Matrix4} modelMatrix The 4x4 transformation matrix that transforms the instance from model to world coordinates. Must have a positive scale on every axis.
   */
  setModelMatrix(index, modelMatrix) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.number.greaterThanOrEquals("index", index, 0);
    Check.typeOf.number.lessThan("index", index, this.length);
    Check.typeOf.object("modelMatrix", modelMatrix);
    if (
      Matrix3.determinant(
        Matrix4.getMatrix3(modelMatrix, scratchRotationScale),
      ) <= 0.0
    ) {
      throw new DeveloperError(
        "modelMatrix must have a positive scale on every axis.",
      );
    }
    //>>includeEnd('debug');

    Matrix4.clone(modelMatrix, this._modelMatrices[index]);
    this._modelMatricesDirty = true;
  }

  /**
   * Called when {@link Viewer} or {@link CesiumWidget} render the scene to
   * get the draw commands needed to render this primitive.
   * <p>
   * Do not call this function directly. This is documented just to
   * list the exceptions that may be propagated when the scene is rendered:
   * </p>
   *
   * @param {object} frameState
   *
   * @exception {RuntimeError} Failed to load external reference.
   */
  update(frameState) {
    if (this._modelMatricesDirty && this._model.ready) {
      updateInstanceTransforms(this);
      this._modelMatricesDirty = false;
    }
    this._model.update(frameState);
  }

  /**
   * Returns true if this object was destroyed; otherwise, false.
   * <br /><br />
   * If this object was destroyed, it should not be used; calling any function other than
   * <code>isDestroyed</code> will result in a {@link DeveloperError} exception.
   *
   * @returns {boolean} <code>true</code> if this object was destroyed; otherwise, <code>false</code>.
   *
   * @see ModelInstanceCollection#destroy
   */
  isDestroyed() {
    return false;
  }

  /**
   * Destroys the WebGL resources held by this object. Destroying an object
   * allows for deterministic release of WebGL resources, instead of relying
   * on the garbage collector to destroy this object.
   * <br /><br />
   * Once an object is destroyed, it should not be used; calling any function
   * other than <code>isDestroyed</code> will result in a {@link DeveloperError}
   * exception. Therefore, assign the return value (<code>undefined</code>) to
   * the object as done in the example.
   *
   * @exception {DeveloperError} This object was destroyed, i.e., destroy() was called.
   *
   * @example
   * collection = collection && collection.destroy();
   *
   * @see ModelInstanceCollection#isDestroyed
   */
  destroy() {
    this._model.destroy();
    return destroyObject(this);
  }

  /**
   * Asynchronously creates a collection that draws a glTF model once per
   * instance. The promise resolves when the glTF JSON is loaded; the
   * collection is ready to render once {@link ModelInstanceCollection#ready}
   * is <code>true</code>.
   *
   * @param {object} options Object with the following properties:
   * @param {string|Resource} options.url The url to the .gltf or .glb file.
   * @param {ModelInstanceOptions[]} options.instances The instances to draw. Must contain at least one instance.
   * @param {boolean} [options.show=true] Whether or not to render the instances.
   * @param {boolean} [options.incrementallyLoadTextures=true] Determine if textures may continue to stream in after the model is loaded.
   * @param {boolean} [options.asynchronous=true] Determines if WebGL resource creation will be spread out over several frames or block until completion once all glTF files are loaded.
   * @param {Axis} [options.upAxis=Axis.Y] The up-axis of the glTF model.
   * @param {Axis} [options.forwardAxis=Axis.Z] The forward-axis of the glTF model.
   *
   * @returns {Promise<ModelInstanceCollection>} A promise that resolves to the created collection.
   *
   * @exception {RuntimeError} The model failed to load.
   *
   * @example
   * const instances = positions.map((position) => ({
   *   modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(position),
   * }));
   * const collection = await Cesium.ModelInstanceCollection.fromGltfAsync({
   *   url: "../../SampleData/models/CesiumMilkTruck/CesiumMilkTruck.glb",
   *   instances,
   * });
   * viewer.scene.primitives.add(collection);
   */
  static async fromGltfAsync(options) {
    options = options ?? Frozen.EMPTY_OBJECT;
    const instances = options.instances;

    //>>includeStart('debug', pragmas.debug);
    Check.defined("options.url", options.url);
    Check.defined("options.instances", instances);
    Check.typeOf.number.greaterThan(
      "options.instances.length",
      instances.length,
      0,
    );
    for (let i = 0; i < instances.length; i++) {
      const rotationScale = Matrix4.getMatrix3(
        instances[i].modelMatrix,
        scratchRotationScale,
      );
      if (Matrix3.determinant(rotationScale) <= 0.0) {
        throw new DeveloperError(
          `options.instances[${i}].modelMatrix must have a positive scale on every axis.`,
        );
      }
    }
    //>>includeEnd('debug');

    const modelMatrices = new Array(instances.length);
    const instanceTransforms = new Array(instances.length);
    for (let i = 0; i < instances.length; i++) {
      modelMatrices[i] = Matrix4.clone(instances[i].modelMatrix);
      instanceTransforms[i] = Matrix4.clone(instances[i].modelMatrix);
    }

    const gltfResource = Resource.createIfNeeded(options.url);
    const loader = new InstancedModelLoader({
      instanceTransforms,
      gltfLoaderOptions: {
        gltfResource,
        asynchronous: options.asynchronous,
        incrementallyLoadTextures: options.incrementallyLoadTextures,
        upAxis: options.upAxis,
        forwardAxis: options.forwardAxis,
      },
    });

    try {
      // @ts-expect-error The 'load' function is private
      await loader.load();
    } catch (error) {
      // @ts-expect-error The 'destroy' function is private
      loader.destroy();
      throw ModelUtility.getError("model", gltfResource.toString(), error);
    }

    const model = new Model({
      loader,
      resource: gltfResource,
      type: ModelType.GLTF,
      show: options.show,
      allowPicking: false,
    });

    // @ts-expect-error The 'credits' property is private
    const resourceCredits = gltfResource.credits;
    if (defined(resourceCredits)) {
      for (let i = 0; i < resourceCredits.length; i++) {
        model._resourceCredits.push(Credit.clone(resourceCredits[i]));
      }
    }

    return new ModelInstanceCollection(model, modelMatrices);
  }
}

/**
 * Uploads the model matrices to the instance buffers and updates the bounds.
 *
 * @param {ModelInstanceCollection} collection
 * @ignore
 */
function updateInstanceTransforms(collection) {
  const model = collection._model;
  const loader = model._loader;
  const center = loader.center;
  const componentTransform = loader.componentTransform;
  const modelMatrices = collection._modelMatrices;
  const count = modelMatrices.length;

  const typedArray =
    collection._transformsTypedArray ?? new Float32Array(count * 12);
  collection._transformsTypedArray = typedArray;

  const translationMin = new Cartesian3(
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  );
  const translationMax = Cartesian3.negate(translationMin, new Cartesian3());
  let scaleMax = 0.0;

  for (let i = 0; i < count; i++) {
    const transform = Matrix4.multiplyTransformation(
      modelMatrices[i],
      componentTransform,
      scratchTransform,
    );
    // Relative to the center the instances were loaded with.
    const translation = Cartesian3.subtract(
      Matrix4.getTranslation(transform, scratchTranslation),
      center,
      scratchTranslation,
    );

    const offset = i * 12;
    typedArray[offset + 0] = transform[0];
    typedArray[offset + 1] = transform[4];
    typedArray[offset + 2] = transform[8];
    typedArray[offset + 3] = translation.x;
    typedArray[offset + 4] = transform[1];
    typedArray[offset + 5] = transform[5];
    typedArray[offset + 6] = transform[9];
    typedArray[offset + 7] = translation.y;
    typedArray[offset + 8] = transform[2];
    typedArray[offset + 9] = transform[6];
    typedArray[offset + 10] = transform[10];
    typedArray[offset + 11] = translation.z;

    Cartesian3.minimumByComponent(translationMin, translation, translationMin);
    Cartesian3.maximumByComponent(translationMax, translation, translationMax);

    const scale = Matrix4.getScale(transform, scratchScale);
    scaleMax = Math.max(scaleMax, scale.x, scale.y, scale.z);
  }

  const runtimeNodes = model.sceneGraph._runtimeNodes;
  for (let i = 0; i < runtimeNodes.length; i++) {
    const runtimeNode = runtimeNodes[i];
    const buffer = runtimeNode?.instancingTransformsBuffer;
    if (!defined(buffer)) {
      continue;
    }
    buffer.copyFromArrayView(typedArray);
    runtimeNode.instancingTranslationMin = Cartesian3.clone(
      translationMin,
      runtimeNode.instancingTranslationMin,
    );
    runtimeNode.instancingTranslationMax = Cartesian3.clone(
      translationMax,
      runtimeNode.instancingTranslationMax,
    );
    runtimeNode.instancingScaleMax = scaleMax;
  }

  // Recomputes the bounding volumes.
  model.resetDrawCommands();
}

/**
 * @typedef {object} ModelInstanceOptions
 * @property {Matrix4} modelMatrix The 4x4 transformation matrix that transforms the instance from model to world coordinates. Must have a positive scale on every axis.
 */

export default ModelInstanceCollection;
