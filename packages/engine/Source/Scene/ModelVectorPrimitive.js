// @ts-check

import {
  Cartesian3,
  ComponentDatatype,
  FixedFrameTransforms,
  HeadingPitchRoll,
  Math as CesiumMath,
  Matrix4,
  defined,
  oneTimeWarning,
} from "@cesium/core";
import isBlobUri from "../Core/isBlobUri.js";
import isDataUri from "../Core/isDataUri.js";
import RequestScheduler from "../Core/RequestScheduler.js";
import Resource from "../Core/Resource.js";
import BufferPoint from "./BufferPoint.js";
import ModelInstanceCollection from "./Model/ModelInstanceCollection.js";
import VectorPrimitive from "./VectorPrimitive.js";

/** @import FrameState from "./FrameState.js"; */
/** @import Axis from "./Axis.js"; */
/** @import BufferPointCollection from "./BufferPointCollection.js"; */
/** @import { BufferPrimitiveChangeTracker } from "./BufferPrimitiveCollection.js"; */

/**
 * @typedef {object} ModelVectorPrimitiveOptions
 * @property {BufferPointCollection} collection The points drawn by the vector primitive.
 * @property {string|Resource|function(BufferPoint): (string|Resource|undefined)} url The url of the glTF model drawn at each point. Points without a url are not drawn. A relative url is resolved against the tile content the point's feature was loaded from, if any. Models of features loaded from tile content use the glTF up and forward axes of the tileset.
 * @property {number|function(BufferPoint): number} [scale=1.0] Uniform scale of each model. Points with a scale that is not positive are not drawn.
 * @property {number|function(BufferPoint): (number|undefined)} [size] Largest dimension of each model's bounding box, in meters, before <code>scale</code> applies. Points without a size draw the model in its own units, and points with a size that is not positive are not drawn.
 * @property {number|function(BufferPoint): number} [heading=0.0] Heading of each model, in radians, as in {@link HeadingPitchRoll#heading}.
 * @property {number|function(BufferPoint): number} [pitch=0.0] Pitch of each model, in radians, as in {@link HeadingPitchRoll#pitch}.
 * @property {number|function(BufferPoint): number} [roll=0.0] Roll of each model, in radians, as in {@link HeadingPitchRoll#roll}.
 * @property {Cartesian3|function(BufferPoint): (Cartesian3|undefined)} [forward] Direction the front of each model points along, in the local east-north-up frame at its point. When defined, <code>heading</code> and <code>pitch</code> are ignored. Points whose direction is zero are not drawn.
 * @property {Cartesian3|function(BufferPoint): Cartesian3} [offset=Cartesian3.ZERO] Translation of each model from its point, in meters in the local east-north-up frame.
 * @property {function(BufferPoint): boolean} [filter] Whether each point is drawn. Points hidden with {@link BufferPrimitive#show} are never drawn.
 * @property {boolean} [show=true] Whether the vector primitive is drawn.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * @typedef {object} ModelRenderContext
 * @property {BufferPointCollection} collection
 * @property {BufferPrimitiveChangeTracker} changeTracker
 * @property {number} styleVersion
 * @property {Matrix4} modelMatrix The collection's model matrix the instances were built with.
 * @property {Map<string, ModelSlot>} slots The models by url key.
 * @property {ModelInstanceCollection[]} models The models drawn in the last frame.
 * @property {ModelSlot[]} queue Slots waiting for their model to be loaded, nearest to the camera last.
 * @property {Cartesian3|undefined} queueCameraPosition The camera position the queue is sorted for.
 * @property {function(): void} destroy
 * @ignore
 */

/**
 * @typedef {object} ModelSlot
 * @property {ModelBatch} batch The batch most recently requested for this url.
 * @property {ModelInstanceCollection|undefined} model The drawn model.
 * @property {number} loadId Incremented per load, so stale loads are discarded.
 * @property {boolean} queued Whether the slot is in the load queue.
 * @ignore
 */

/**
 * @typedef {object} ModelBatch
 * @property {string|Resource} url
 * @property {Axis|undefined} upAxis
 * @property {Axis|undefined} forwardAxis
 * @property {Array<{modelMatrix: Matrix4, size: number|undefined, pickObject: object|undefined}>} instances
 * @property {boolean} allowPicking
 * @property {string} key
 * @property {string|undefined} serverKey Undefined for data and blob uris, which are not throttled.
 * @property {Cartesian3} position World position of the first instance.
 * @property {number} distance
 * @ignore
 */

// Scratch variables.
const point = new BufferPoint();
const position = new Cartesian3();
const headingPitchRoll = new HeadingPitchRoll();
const eastNorthUp = new Matrix4();
const offset = new Cartesian3();

/**
 * Draws a glTF model at each point of a {@link BufferPointCollection}. Points
 * with the same model url are drawn with one {@link ModelInstanceCollection},
 * so each distinct model is loaded once and drawn with GPU instancing.
 *
 * <p>Each visual property is either one value for every point, or a callback
 * returning the value for a given point. The point passed to a callback is
 * reused between calls and must not be retained. Callbacks are evaluated when
 * a point is added or changed, or when a property is assigned; call
 * {@link VectorPrimitive#makeStyleDirty} after changing data that a callback
 * reads. Each model whose instances changed is loaded again whenever the
 * callbacks are evaluated.</p>
 *
 * <p>Models are loaded nearest to the camera first, and a model waits while
 * its server has as many active requests as {@link RequestScheduler} allows.</p>
 *
 * <p>When the collection allows picking, {@link Scene#pick} returns the
 * {@link BufferPrimitive#pickObject} of the point a picked model is drawn at.</p>
 *
 * @example
 * viewer.scene.primitives.add(
 *   new Cesium.ModelVectorPrimitive({
 *     collection,
 *     url: "../../SampleData/models/CesiumMilkTruck/CesiumMilkTruck.glb",
 *     heading: Cesium.Math.toRadians(90.0),
 *   }),
 * );
 *
 * @extends VectorPrimitive
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */
class ModelVectorPrimitive extends VectorPrimitive {
  /**
   * @param {ModelVectorPrimitiveOptions} options
   */
  constructor(options) {
    super(options);

    this.url = options.url;
    this.scale = options.scale ?? 1.0;
    this.size = options.size;
    this.heading = options.heading ?? 0.0;
    this.pitch = options.pitch ?? 0.0;
    this.roll = options.roll ?? 0.0;
    this.forward = options.forward;
    this.offset = options.offset ?? Cartesian3.ZERO;
    this.filter = options.filter;
  }

  /**
   * The points drawn by the vector primitive. The vector primitive does not own
   * the collection; destroying it leaves the collection intact.
   *
   * @type {BufferPointCollection}
   * @readonly
   * @override
   */
  get collection() {
    return /** @type {BufferPointCollection} */ (this._collection);
  }

  /**
   * The url of the glTF model drawn at each point. Points without a url are
   * not drawn.
   * @type {string|Resource|function(BufferPoint): (string|Resource|undefined)}
   */
  get url() {
    return this._getStyle("url");
  }

  set url(value) {
    this._setStyle("url", value);
  }

  /**
   * Uniform scale of each model. Points with a scale that is not positive are
   * not drawn.
   * @type {number|function(BufferPoint): number}
   * @default 1.0
   */
  get scale() {
    return this._getStyle("scale");
  }

  set scale(value) {
    this._setStyle("scale", value);
  }

  /**
   * Largest dimension of each model's bounding box, in meters, before
   * {@link ModelVectorPrimitive#scale} applies. When undefined, each model is
   * drawn in its own units. Points with a size that is not positive are not
   * drawn.
   * @type {undefined|number|function(BufferPoint): (number|undefined)}
   */
  get size() {
    return this._getStyle("size");
  }

  set size(value) {
    this._setStyle("size", value);
  }

  /**
   * Heading of each model, in radians, as in {@link HeadingPitchRoll#heading}.
   * @type {number|function(BufferPoint): number}
   * @default 0.0
   */
  get heading() {
    return this._getStyle("heading");
  }

  set heading(value) {
    this._setStyle("heading", value);
  }

  /**
   * Pitch of each model, in radians, as in {@link HeadingPitchRoll#pitch}.
   * @type {number|function(BufferPoint): number}
   * @default 0.0
   */
  get pitch() {
    return this._getStyle("pitch");
  }

  set pitch(value) {
    this._setStyle("pitch", value);
  }

  /**
   * Roll of each model, in radians, as in {@link HeadingPitchRoll#roll}.
   * @type {number|function(BufferPoint): number}
   * @default 0.0
   */
  get roll() {
    return this._getStyle("roll");
  }

  set roll(value) {
    this._setStyle("roll", value);
  }

  /**
   * Direction the front of each model points along, in the local
   * east-north-up frame at its point. When defined,
   * {@link ModelVectorPrimitive#heading} and {@link ModelVectorPrimitive#pitch}
   * are ignored. Points whose direction is zero are not drawn.
   * @type {undefined|Cartesian3|function(BufferPoint): (Cartesian3|undefined)}
   */
  get forward() {
    return this._getStyle("forward");
  }

  set forward(value) {
    this._setStyle("forward", value);
  }

  /**
   * Translation of each model from its point, in meters in the local
   * east-north-up frame.
   * @type {Cartesian3|function(BufferPoint): Cartesian3}
   * @default Cartesian3.ZERO
   */
  get offset() {
    return this._getStyle("offset");
  }

  set offset(value) {
    this._setStyle("offset", value);
  }

  /**
   * Whether each point is drawn. When undefined, every point is drawn. Points
   * hidden with {@link BufferPrimitive#show} are never drawn.
   * @type {undefined|function(BufferPoint): boolean}
   */
  get filter() {
    return this._getStyle("filter");
  }

  set filter(value) {
    this._setStyle("filter", value);
  }

  /**
   * @param {FrameState} frameState
   * @param {ModelRenderContext|undefined} renderContext
   * @returns {ModelRenderContext}
   * @protected
   * @override
   * @ignore
   */
  _render(frameState, renderContext) {
    const collection = this.collection;
    renderContext = renderContext ?? createRenderContext(collection);

    const tracker = renderContext.changeTracker;
    if (
      tracker.full ||
      tracker.count > 0 ||
      renderContext.styleVersion !== this._styleVersion ||
      !Matrix4.equals(renderContext.modelMatrix, collection.modelMatrix)
    ) {
      renderContext.styleVersion = this._styleVersion;
      Matrix4.clone(collection.modelMatrix, renderContext.modelMatrix);
      loadModels(this, renderContext);
      collection._makeClean(tracker);
    }

    startLoads(renderContext, frameState);

    const models = renderContext.models;
    models.length = 0;
    for (const slot of renderContext.slots.values()) {
      if (defined(slot.model)) {
        slot.model.update(frameState);
        models.push(slot.model);
      }
    }
    return renderContext;
  }

  /**
   * Returns the instances of the drawn points, grouped by model url.
   *
   * @returns {Map<string, ModelBatch>}
   * @ignore
   */
  _createInstances() {
    /** @type {Map<string, ModelBatch>} */
    const batches = new Map();
    const collection = this.collection;
    const filter = this.filter;
    const normalized = collection.positionNormalized;
    const datatype = collection.positionDatatype;
    // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
    const dequantize = ComponentDatatype.dequantize;
    for (let i = 0; i < collection.primitiveCount; i++) {
      collection.get(i, point);
      if (!point.show || (defined(filter) && !filter(point))) {
        continue;
      }

      const url = VectorPrimitive._evaluate(this.url, point);
      const scale = VectorPrimitive._evaluate(this.scale, point);
      const size = VectorPrimitive._evaluate(this.size, point);
      if (
        !defined(url) ||
        url === "" ||
        !(scale > 0.0) ||
        (defined(size) && !(size > 0.0))
      ) {
        continue;
      }
      const forward = VectorPrimitive._evaluate(this.forward, point);
      if (defined(forward)) {
        if (!headingPitchFromDirection(forward, headingPitchRoll)) {
          continue;
        }
      } else {
        headingPitchRoll.heading = VectorPrimitive._evaluate(
          this.heading,
          point,
        );
        headingPitchRoll.pitch = VectorPrimitive._evaluate(this.pitch, point);
      }
      headingPitchRoll.roll = VectorPrimitive._evaluate(this.roll, point);

      const key =
        url instanceof Resource ? url.getUrlComponent(true, true) : url;
      let batch = batches.get(key);
      if (!defined(batch)) {
        const content = /** @type {*} */ (point.pickObject)?.content;
        const tileset = content?.tileset;
        const resolvedUrl = resolveUrl(url, content?._resource);
        const urlString =
          resolvedUrl instanceof Resource
            ? resolvedUrl.getUrlComponent()
            : resolvedUrl;
        batch = {
          url: resolvedUrl,
          upAxis: tileset?._modelUpAxis,
          forwardAxis: tileset?._modelForwardAxis,
          instances: [],
          allowPicking: collection._allowPicking,
          key,
          serverKey:
            isDataUri(urlString) || isBlobUri(urlString)
              ? undefined
              : RequestScheduler.getServerKey(urlString),
          position: new Cartesian3(),
          distance: 0.0,
        };
        batches.set(key, batch);
      }

      point.getPosition(position);
      if (normalized) {
        position.x = dequantize(position.x, datatype);
        position.y = dequantize(position.y, datatype);
        position.z = dequantize(position.z, datatype);
      }
      Matrix4.multiplyByPoint(collection.modelMatrix, position, position);
      Cartesian3.clone(VectorPrimitive._evaluate(this.offset, point), offset);
      if (!Cartesian3.equals(offset, Cartesian3.ZERO)) {
        FixedFrameTransforms.eastNorthUpToFixedFrame(
          position,
          undefined,
          eastNorthUp,
        );
        Matrix4.multiplyByPointAsVector(eastNorthUp, offset, offset);
        Cartesian3.add(position, offset, position);
      }
      if (batch.instances.length === 0) {
        Cartesian3.clone(position, batch.position);
      }
      const modelMatrix = FixedFrameTransforms.headingPitchRollToFixedFrame(
        position,
        headingPitchRoll,
        undefined,
        undefined,
        new Matrix4(),
      );
      Matrix4.multiplyByUniformScale(modelMatrix, scale, modelMatrix);
      batch.instances.push({ modelMatrix, size, pickObject: point.pickObject });
    }
    return batches;
  }
}

/**
 * @param {BufferPointCollection} collection
 * @returns {ModelRenderContext}
 * @ignore
 */
function createRenderContext(collection) {
  return {
    collection,
    changeTracker: collection._addChangeTracker(),
    styleVersion: -1,
    modelMatrix: Matrix4.clone(collection.modelMatrix),
    slots: new Map(),
    models: [],
    queue: [],
    queueCameraPosition: undefined,
    destroy: destroyRenderContext,
  };
}

/**
 * Sets the heading and pitch that point a model's front along a direction in
 * the local east-north-up frame.
 *
 * @param {Cartesian3} direction
 * @param {HeadingPitchRoll} result
 * @returns {boolean} False if the direction is zero.
 * @ignore
 */
function headingPitchFromDirection(direction, result) {
  const horizontal = Math.hypot(direction.x, direction.y);
  if (horizontal === 0.0 && direction.z === 0.0) {
    return false;
  }
  // A model at zero heading faces east, and positive heading turns it clockwise.
  result.heading =
    horizontal === 0.0
      ? 0.0
      : CesiumMath.zeroToTwoPi(Math.atan2(-direction.y, direction.x));
  result.pitch = Math.atan2(direction.z, horizontal);
  return true;
}

/**
 * Resolves a relative url against the resource of the tile content a feature was loaded from.
 *
 * @param {string|Resource} url
 * @param {Resource|undefined} base
 * @returns {string|Resource}
 * @ignore
 */
function resolveUrl(url, base) {
  return url instanceof Resource || !(base instanceof Resource)
    ? url
    : base.getDerivedResource({ url });
}

/**
 * Queues one {@link ModelInstanceCollection} per model url whose instances
 * changed. The models are loaded by <code>startLoads</code>.
 *
 * @param {ModelVectorPrimitive} primitive
 * @param {ModelRenderContext} renderContext
 * @ignore
 */
function loadModels(primitive, renderContext) {
  const slots = renderContext.slots;
  const batches = primitive._createInstances();
  for (const [key, slot] of slots) {
    if (!batches.has(key)) {
      destroySlot(slot);
      slots.delete(key);
    }
  }
  renderContext.queue = renderContext.queue.filter(
    (slot) => slots.get(slot.batch.key) === slot,
  );

  for (const [key, batch] of batches) {
    let slot = slots.get(key);
    if (
      defined(slot) &&
      instancesEqual(slot.batch.instances, batch.instances)
    ) {
      continue;
    }
    if (!defined(slot)) {
      slot = {
        batch,
        model: undefined,
        loadId: 0,
        queued: false,
      };
      slots.set(key, slot);
    }
    destroySlot(slot);
    slot.batch = batch;
    slot.loadId++;
    if (!slot.queued) {
      slot.queued = true;
      renderContext.queue.push(slot);
    }
  }
  renderContext.queueCameraPosition = undefined;
}

/**
 * Starts loading queued models, nearest to the camera first, while their
 * server has open request slots.
 *
 * @param {ModelRenderContext} renderContext
 * @param {FrameState} frameState
 * @ignore
 */
function startLoads(renderContext, frameState) {
  const queue = renderContext.queue;
  if (queue.length === 0) {
    return;
  }

  const cameraPosition = frameState.camera.positionWC;
  if (!Cartesian3.equals(cameraPosition, renderContext.queueCameraPosition)) {
    renderContext.queueCameraPosition = Cartesian3.clone(
      cameraPosition,
      renderContext.queueCameraPosition,
    );
    for (const { batch } of queue) {
      batch.distance = Cartesian3.distanceSquared(
        batch.position,
        cameraPosition,
      );
    }
    queue.sort((a, b) => b.batch.distance - a.batch.distance);
  }

  const slots = renderContext.slots;
  while (queue.length > 0) {
    const slot = queue[queue.length - 1];
    const batch = slot.batch;
    // Starting a load issues its request, which takes one of the server's slots.
    if (
      RequestScheduler.throttleRequests &&
      defined(batch.serverKey) &&
      !RequestScheduler.serverHasOpenSlots(batch.serverKey)
    ) {
      break;
    }
    queue.pop();
    slot.queued = false;
    const loadId = slot.loadId;

    ModelInstanceCollection.fromGltfAsync({
      url: batch.url,
      instances: batch.instances,
      allowPicking: batch.allowPicking,
      upAxis: batch.upAxis,
      forwardAxis: batch.forwardAxis,
    })
      .then((model) => {
        if (slots.get(batch.key) !== slot || slot.loadId !== loadId) {
          model.destroy();
          return;
        }
        slot.model = model;
      })
      .catch((error) => {
        oneTimeWarning(
          `model-vector-primitive-${batch.key}`,
          `Failed to load model "${batch.key}": ${error}`,
        );
      });
  }
}

/**
 * @param {Array<{modelMatrix: Matrix4, size: number|undefined, pickObject: object|undefined}>} left
 * @param {Array<{modelMatrix: Matrix4, size: number|undefined, pickObject: object|undefined}>} right
 * @returns {boolean}
 * @ignore
 */
function instancesEqual(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i++) {
    if (
      left[i].size !== right[i].size ||
      left[i].pickObject !== right[i].pickObject ||
      !Matrix4.equals(left[i].modelMatrix, right[i].modelMatrix)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * @param {ModelSlot} slot
 * @ignore
 */
function destroySlot(slot) {
  slot.model?.destroy();
  slot.model = undefined;
}

/**
 * @this {ModelRenderContext}
 * @ignore
 */
function destroyRenderContext() {
  this.collection._removeChangeTracker(this.changeTracker);
  for (const slot of this.slots.values()) {
    destroySlot(slot);
  }
  this.slots.clear();
  this.models.length = 0;
  this.queue.length = 0;
}

export default ModelVectorPrimitive;
