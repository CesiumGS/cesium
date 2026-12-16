// @ts-check

import {
  Cartesian3,
  FixedFrameTransforms,
  HeadingPitchRoll,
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
 * @property {ModelBatch[]} queue Models waiting to be loaded, nearest to the camera last.
 * @property {Cartesian3|undefined} queueCameraPosition The camera position the queue is sorted for.
 * @property {function(): void} destroy
 * @ignore
 */

/**
 * @typedef {object} ModelBatch
 * @property {string|Resource} url
 * @property {Axis|undefined} upAxis
 * @property {Axis|undefined} forwardAxis
 * @property {Array<{modelMatrix: Matrix4, pickObject: object|undefined}>} instances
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

    startLoads(renderContext, frameState);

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

      Matrix4.multiplyByPoint(
        collection.modelMatrix,
        point.getPosition(position),
        position,
      );
      if (batch.instances.length === 0) {
        Cartesian3.clone(position, batch.position);
      }
      headingPitchRoll.heading = VectorPrimitive._evaluate(this.heading, point);
      const modelMatrix = FixedFrameTransforms.headingPitchRollToFixedFrame(
        position,
        headingPitchRoll,
        undefined,
        undefined,
        new Matrix4(),
      );
      Matrix4.multiplyByUniformScale(modelMatrix, scale, modelMatrix);
      batch.instances.push({ modelMatrix, pickObject: point.pickObject });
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
    queueCameraPosition: undefined,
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
 * The models are queued, and loaded by <code>startLoads</code>.
 *
 * @param {ModelVectorPrimitive} primitive
 * @param {ModelRenderContext} renderContext
 * @ignore
 */
function loadModels(primitive, renderContext) {
  destroyModels(renderContext);
  renderContext.queue = Array.from(primitive._createInstances().values());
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
    for (const batch of queue) {
      batch.distance = Cartesian3.distanceSquared(
        batch.position,
        cameraPosition,
      );
    }
    queue.sort((a, b) => b.distance - a.distance);
  }

  const generation = renderContext.generation;
  while (queue.length > 0) {
    const batch = queue[queue.length - 1];
    // Starting a load issues its request, which takes one of the server's slots.
    if (
      RequestScheduler.throttleRequests &&
      defined(batch.serverKey) &&
      !RequestScheduler.serverHasOpenSlots(batch.serverKey)
    ) {
      break;
    }
    queue.pop();

    ModelInstanceCollection.fromGltfAsync({
      url: batch.url,
      instances: batch.instances,
      allowPicking: batch.allowPicking,
      upAxis: batch.upAxis,
      forwardAxis: batch.forwardAxis,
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
          `model-vector-primitive-${batch.key}`,
          `Failed to load model "${batch.key}": ${error}`,
        );
      });
  }
}

/**
 * Destroys the models and discards models that are queued or still loading.
 *
 * @param {ModelRenderContext} renderContext
 * @ignore
 */
function destroyModels(renderContext) {
  renderContext.generation++;
  for (const model of renderContext.models) {
    model.destroy();
  }
  renderContext.models.length = 0;
  renderContext.queue.length = 0;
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
