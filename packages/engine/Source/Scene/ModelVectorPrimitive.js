// @ts-check

import {
  Cartesian3,
  FixedFrameTransforms,
  HeadingPitchRoll,
  Matrix4,
  defined,
  oneTimeWarning,
} from "@cesium/core";
import Resource from "../Core/Resource.js";
import RequestScheduler from "../Core/RequestScheduler.js";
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
 * @property {number|function(BufferPoint): number} [heading=0.0] Heading of each model, in radians, as in {@link HeadingPitchRoll#heading}.
 * @property {function(BufferPoint): boolean} [filter] Whether each point is drawn. Points hidden with {@link BufferPrimitive#show} are never drawn.
 * @property {boolean} [show=true] Whether the vector primitive is drawn.
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * @typedef {object} ModelRenderContext
 * @property {BufferPointCollection} collection
 * @property {BufferPrimitiveChangeTracker} changeTracker
 * @property {number} styleVersion
 * @property {number} generation Incremented when the models are replaced, so stale loads are discarded.
 * @property {ModelInstanceCollection[]} models
 * @property {ModelQueueEntry[]} queue
 * @property {function(): void} destroy
 * @ignore
 */

/**
 * @typedef {object} ModelBatch
 * @property {string|Resource} url
 * @property {Axis|undefined} upAxis
 * @property {Axis|undefined} forwardAxis
 * @property {Array<{modelMatrix: Matrix4}>} instances
 * @ignore
 */

/**
 * @typedef {object} ModelQueueEntry
 * @property {string} key
 * @property {string|Resource} url
 * @property {string} serverKey
 * @property {Axis|undefined} upAxis
 * @property {Axis|undefined} forwardAxis
 * @property {Array<{modelMatrix: Matrix4}>} instances
 * @ignore
 */

// Scratch variables.
const point = new BufferPoint();
const position = new Cartesian3();
const headingPitchRoll = new HeadingPitchRoll();
const queuePosition = new Cartesian3();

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
 * reads. The models are loaded again whenever the callbacks are evaluated.</p>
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
    this.heading = options.heading ?? 0.0;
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
      tracker.count > 0 ||
      renderContext.styleVersion !== this._styleVersion
    ) {
      renderContext.styleVersion = this._styleVersion;
      loadModels(this, renderContext);
      collection._makeClean(tracker);
    }

    processLoadQueue(renderContext, frameState.camera.positionWC);

    for (const model of renderContext.models) {
      model.update(frameState);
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
    for (let i = 0; i < collection.primitiveCount; i++) {
      collection.get(i, point);
      if (!point.show || (defined(filter) && !filter(point))) {
        continue;
      }

      const url = VectorPrimitive._evaluate(this.url, point);
      const scale = VectorPrimitive._evaluate(this.scale, point);
      if (!defined(url) || url === "" || !(scale > 0.0)) {
        continue;
      }

      const key =
        url instanceof Resource ? url.getUrlComponent(true, true) : url;
      let batch = batches.get(key);
      if (!defined(batch)) {
        const content = /** @type {*} */ (point.pickObject)?.content;
        const tileset = content?.tileset;
        batch = {
          url: resolveUrl(url, content?._resource),
          upAxis: tileset?._modelUpAxis,
          forwardAxis: tileset?._modelForwardAxis,
          instances: [],
        };
        batches.set(key, batch);
      }

      Matrix4.multiplyByPoint(
        collection.modelMatrix,
        point.getPosition(position),
        position,
      );
      headingPitchRoll.heading = VectorPrimitive._evaluate(this.heading, point);
      const modelMatrix = FixedFrameTransforms.headingPitchRollToFixedFrame(
        position,
        headingPitchRoll,
        undefined,
        undefined,
        new Matrix4(),
      );
      Matrix4.multiplyByUniformScale(modelMatrix, scale, modelMatrix);
      batch.instances.push({ modelMatrix });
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
    generation: 0,
    models: [],
    queue: [],
    destroy: destroyRenderContext,
  };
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
 * Replaces the models with one {@link ModelInstanceCollection} per model url.
 *
 * @param {ModelVectorPrimitive} primitive
 * @param {ModelRenderContext} renderContext
 * @ignore
 */
function loadModels(primitive, renderContext) {
  destroyModels(renderContext);
  const generation = renderContext.generation;

  for (const [
    key,
    { url, upAxis, forwardAxis, instances },
  ] of primitive._createInstances()) {
    const urlComponent =
      url instanceof Resource ? url.getUrlComponent(true, true) : url;
    renderContext.queue.push({
      key,
      url,
      serverKey: RequestScheduler.getServerKey(urlComponent),
      upAxis,
      forwardAxis,
      instances,
    });
  }

  if (!RequestScheduler.throttleRequests) {
    const queue = renderContext.queue;
    renderContext.queue = [];
    for (const entry of queue) {
      startModelLoad(entry, renderContext, generation);
    }
  }
}

/**
 * Starts queued model loads while server request slots are available.
 *
 * @param {ModelRenderContext} renderContext
 * @param {Cartesian3} cameraPosition
 * @ignore
 */
function processLoadQueue(renderContext, cameraPosition) {
  if (renderContext.queue.length === 0) {
    return;
  }

  const generation = renderContext.generation;
  if (!RequestScheduler.throttleRequests) {
    const queue = renderContext.queue;
    renderContext.queue = [];
    for (const entry of queue) {
      startModelLoad(entry, renderContext, generation);
    }
    return;
  }

  renderContext.queue.sort(
    (a, b) =>
      distanceSquaredToModel(a, cameraPosition) -
      distanceSquaredToModel(b, cameraPosition),
  );

  const remaining = [];
  for (const entry of renderContext.queue) {
    if (RequestScheduler.serverHasOpenSlots(entry.serverKey)) {
      startModelLoad(entry, renderContext, generation);
    } else {
      remaining.push(entry);
    }
  }
  renderContext.queue = remaining;
}

/**
 * @param {ModelQueueEntry} entry
 * @param {ModelRenderContext} renderContext
 * @param {number} generation
 * @ignore
 */
function startModelLoad(entry, renderContext, generation) {
  ModelInstanceCollection.fromGltfAsync({
    url: entry.url,
    instances: entry.instances,
    upAxis: entry.upAxis,
    forwardAxis: entry.forwardAxis,
  })
    .then((model) => {
      if (renderContext.generation !== generation) {
        model.destroy();
        return;
      }
      renderContext.models.push(model);
    })
    .catch((error) => {
      oneTimeWarning(
        `model-vector-primitive-${entry.key}`,
        `Failed to load model "${entry.key}": ${error}`,
      );
    });
}

/**
 * @param {ModelQueueEntry} entry
 * @param {Cartesian3} cameraPosition
 * @returns {number}
 * @ignore
 */
function distanceSquaredToModel(entry, cameraPosition) {
  let distanceSquared = Number.POSITIVE_INFINITY;
  for (const instance of entry.instances) {
    Matrix4.getTranslation(instance.modelMatrix, queuePosition);
    const instanceDistanceSquared = Cartesian3.distanceSquared(
      queuePosition,
      cameraPosition,
    );
    distanceSquared = Math.min(distanceSquared, instanceDistanceSquared);
  }
  return distanceSquared;
}

/**
 * Destroys the models and discards models that are still loading.
 *
 * @param {ModelRenderContext} renderContext
 * @ignore
 */
function destroyModels(renderContext) {
  renderContext.generation++;
  renderContext.queue.length = 0;
  for (const model of renderContext.models) {
    model.destroy();
  }
  renderContext.models.length = 0;
}

/**
 * @this {ModelRenderContext}
 * @ignore
 */
function destroyRenderContext() {
  this.collection._removeChangeTracker(this.changeTracker);
  destroyModels(this);
}

export default ModelVectorPrimitive;
