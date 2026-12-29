// @ts-check

import {
  DeveloperError,
  Ellipsoid,
  Matrix4,
  clone,
  defined,
  destroyObject,
} from "@cesium/core";
import BufferPoint from "./BufferPoint.js";
import BufferPointCollection from "./BufferPointCollection.js";
import BufferPointMaterial from "./BufferPointMaterial.js";
import BufferPolygon from "./BufferPolygon.js";
import BufferPolygonCollection from "./BufferPolygonCollection.js";
import BufferPolygonMaterial from "./BufferPolygonMaterial.js";
import BufferPolyline from "./BufferPolyline.js";
import BufferPolylineCollection from "./BufferPolylineCollection.js";
import BufferPolylineMaterial from "./BufferPolylineMaterial.js";
import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js";
import Cesium3DTileStyle from "./Cesium3DTileStyle.js";
import Cesium3DTileVectorFeature from "./Cesium3DTileVectorFeature.js";
import { createGeoJsonCollections } from "./GeoJsonPrimitive.js";
import HeightReference, { isHeightReferenceClamp } from "./HeightReference.js";
import Model from "./Model/Model.js";
import ModelUtility from "./Model/ModelUtility.js";
import Pass from "../Renderer/Pass.js";

import VectorPropertyTable from "./VectorPropertyTable.js";
/** @import { PackedVectorTile } from "./buildVectorTileBuffers.js"; */
/** @import { VectorTileResult } from "./Model/createVectorTileBuffersFromModelComponents.js"; */
import VectorProvider from "../Core/VectorProvider.js";
import createVectorTileBuffersFromModelComponents from "./Model/createVectorTileBuffersFromModelComponents.js";

/** @import BufferPrimitive from "./BufferPrimitive.js"; */
/** @import Cesium3DTileBatchTable from "./Cesium3DTileBatchTable.js"; */
/** @import { Cartesian3 } from "@cesium/core"; */
/** @import Cesium3DContentGroup from "./Cesium3DContentGroup.js"; */
/** @import Cesium3DTile from "./Cesium3DTile.js"; */
/** @import { GeoJson } from "../Core/globalTypes.js"; */
/** @import Cesium3DTileset from "./Cesium3DTileset.js"; */
/** @import { Color } from "@cesium/core"; */
/** @import FeatureLayer from "./FeatureLayer.js"; */
/** @import FrameState from "./FrameState.js"; */
/** @import ImplicitMetadataView from "./ImplicitMetadataView.js"; */
/** @import { Ray } from "@cesium/core"; */
/** @import Resource from "../Core/Resource.js"; */
/** @import VectorPrimitiveGroup from "./VectorPrimitiveGroup.js"; */

/** @ignore */
const point = new BufferPoint();
/** @ignore */
const polyline = new BufferPolyline();
/** @ignore */
const polygon = new BufferPolygon();

/** @ignore */
const pointMaterial = new BufferPointMaterial();
/** @ignore */
const polylineMaterial = new BufferPolylineMaterial();
/** @ignore */
const polygonMaterial = new BufferPolygonMaterial();

/** @ignore */
const scratchTileModelMatrix = new Matrix4();

/**
 * Vector tile content. This path decodes glTF primitives or GeoJSON features
 * into vector buffers, then renders with dedicated vector primitives.
 *
 * @ignore
 */
class VectorGltf3DTileContent {
  /**
   * @param {Cesium3DTileset} tileset
   * @param {Cesium3DTile} tile
   * @param {Resource} resource
   */
  constructor(tileset, tile, resource) {
    /** @type {Cesium3DTileset} */
    this._tileset = tileset;
    /** @type {Cesium3DTile} */
    this._tile = tile;
    /** @type {Resource} */
    this._resource = resource;

    /** @type {Model} */
    this._model = undefined;

    /**
     * List of all vector primitive collections.
     * @type {Array<BufferPrimitiveCollection<BufferPrimitive>>}
     */
    this._collections = [];

    /**
     * List of transform matrices for each collection; order matches 'collections'.
     * @type {Array<Matrix4>}
     */
    this._collectionLocalMatrices = [];

    /**
     * Maps vector primitive collection -> propertyTableId.
     * @type {Map<BufferPrimitiveCollection<BufferPrimitive>, number>}
     */
    this._collectionFeatureTableIds = new Map();

    /**
     * Maps vector primitive collection -> feature layer of its source layer.
     * @type {Map<BufferPrimitiveCollection<BufferPrimitive>, FeatureLayer>}
     */
    this._collectionFeatureLayers = new Map();

    /**
     * Maps group returned by {@link VectorStyle#compile} -> collection -> the
     * primitives drawing the collection, or undefined if the style draws none.
     * @type {Map<VectorPrimitiveGroup, Map<BufferPrimitiveCollection<BufferPrimitive>, VectorPrimitiveGroup|undefined>>}
     */
    this._styledPrimitives = new Map();

    /**
     * Maps propertyTableId -> featureId -> feature. Note that Feature IDs are
     * unique within their assigned property table, but not globally unique.
     * @type {Map<number, Map<number, Cesium3DTileVectorFeature>>}
     */
    this._featuresByTableId = new Map();

    /**
     * Batch tables of GeoJSON and direct MVT content. Content loaded from glTF uses the
     * model's feature tables instead.
     * @type {Array<GeoJsonBatchTable | VectorPropertyTable>}
     */
    this._batchTables = [];

    /** @type {ImplicitMetadataView} */
    this._metadata = undefined;
    /** @type {Cesium3DContentGroup} */
    this._group = undefined;

    /**
     * Whether this content (and all collections that it contains) is
     * currently shown.
     *
     * @type {boolean}
     */
    this._show = true;

    /** @type {boolean} */
    this.featurePropertiesDirty = false;

    /** @type {boolean} */
    this._ready = false;

    /** @type {Matrix4} */
    this._modelMatrix = Matrix4.clone(Matrix4.IDENTITY);
  }

  get featuresLength() {
    return this.batchTables.reduce(
      (acc, batchTable) => acc + batchTable.featuresLength,
      0,
    );
  }

  get pointsLength() {
    return this._collections
      .filter((collection) => collection instanceof BufferPointCollection)
      .reduce((acc, collection) => acc + collection.primitiveCount, 0);
  }

  get trianglesLength() {
    return this._collections.reduce((acc, collection) => {
      if (collection instanceof BufferPolygonCollection) {
        return acc + collection.triangleCount;
      } else if (collection instanceof BufferPolylineCollection) {
        return acc + (collection.vertexCount - collection.primitiveCount) * 2;
      }
      return acc;
    }, 0);
  }

  get geometryByteLength() {
    return this._collections.reduce((totalByteLength, collection) => {
      return totalByteLength + collection.byteLength;
    }, 0);
  }

  get texturesByteLength() {
    return 0;
  }

  get batchTableByteLength() {
    if (!defined(this._model)) {
      return this._batchTables.reduce(
        (sum, table) =>
          sum +
          (table instanceof VectorPropertyTable
            ? table.batchTableByteLength
            : 0),
        0,
      );
    }
    // @ts-expect-error Requires Model conversion to ES6 class.
    const statistics = this._model.statistics;
    return (
      statistics.propertyTablesByteLength + statistics.batchTexturesByteLength
    );
  }

  /** @returns {undefined} */
  get innerContents() {
    return undefined;
  }

  get ready() {
    return this._ready;
  }

  get tileset() {
    return this._tileset;
  }

  get tile() {
    return this._tile;
  }

  get url() {
    return this._resource.getUrlComponent(true);
  }

  /** @type {Cesium3DTileBatchTable[]} */
  get batchTables() {
    if (defined(this._model)) {
      return this._model._featureTables;
    }
    // Both lightweight tables implement the methods that features read.
    return /** @type {*} */ (this._batchTables);
  }

  /**
   * @type {Cesium3DTileBatchTable}
   * @deprecated See {@link batchTables}.
   */
  get batchTable() {
    throw new DeveloperError("Deprecated: Use `content.batchTables`.");
  }

  /** @type {ImplicitMetadataView} */
  get metadata() {
    return this._metadata;
  }

  set metadata(value) {
    this._metadata = value;
  }

  /** @type {Cesium3DContentGroup} */
  get group() {
    return this._group;
  }

  set group(value) {
    this._group = value;
  }

  /** @inheritdoc */
  get show() {
    return this._show;
  }
  set show(value) {
    this._show = value;
    this.applyShow(this.show);
  }
  /**
   * Apply the given 'show' flag to all collections
   *
   * @param {boolean} show The flag
   */
  applyShow(show) {
    for (const collection of this._collections) {
      collection.show = show;
    }
  }

  /**
   * @param {number} featureId
   * @param {number} [featureTableId]
   * @returns {Cesium3DTileVectorFeature}
   */
  getFeature(featureId, featureTableId) {
    return this._featuresByTableId.get(featureTableId)?.get(featureId);
  }

  /**
   * @param {number} featureId
   * @param {string} name
   * @param {number} [featureTableId]
   * @returns {boolean}
   */
  hasProperty(featureId, name, featureTableId) {
    const feature = this.getFeature(featureId, featureTableId);
    return feature ? feature.hasProperty(name) : false;
  }

  /**
   * @param {boolean} enabled
   * @param {Color} color
   */
  applyDebugSettings(enabled, color) {
    const colorString = enabled
      ? `color("${color.toCssHexString()}", 1.0)`
      : 'color("white", 1.0)';
    this.applyStyle(new Cesium3DTileStyle({ color: colorString }));
  }

  /**
   * @param {*} style
   */
  applyStyle(style) {
    const isPointCollection = /** @param {unknown} c */ (c) =>
      c instanceof BufferPointCollection;
    const isPolylineCollection = /** @param {unknown} c */ (c) =>
      c instanceof BufferPolylineCollection;
    const isPolygonCollection = /** @param {unknown} c */ (c) =>
      c instanceof BufferPolygonCollection;

    for (const collection of this._collections.filter(isPointCollection)) {
      const featureTableId = this._collectionFeatureTableIds.get(collection);
      for (let i = 0, il = collection.primitiveCount; i < il; i++) {
        collection.get(i, point);
        const feature = this.getFeature(point.featureId, featureTableId);

        if (defined(style.show)) {
          point.show = style.show.evaluate(feature);
        }
        if (defined(style.color)) {
          style.color.evaluate(feature, pointMaterial.color);
        }
        if (defined(style.pointSize)) {
          pointMaterial.size = style.pointSize.evaluate(feature);
        }
        if (defined(style.pointOutlineWidth)) {
          pointMaterial.outlineWidth =
            style.pointOutlineWidth.evaluate(feature);
        }
        if (defined(style.pointOutlineColor)) {
          style.pointOutlineColor.evaluate(feature, pointMaterial.outlineColor);
        }

        point.setMaterial(pointMaterial);
      }
    }

    for (const collection of this._collections.filter(isPolylineCollection)) {
      const featureTableId = this._collectionFeatureTableIds.get(collection);
      for (let i = 0, il = collection.primitiveCount; i < il; i++) {
        collection.get(i, polyline);
        const feature = this.getFeature(polyline.featureId, featureTableId);

        if (defined(style.show)) {
          polyline.show = style.show.evaluate(feature);
        }
        if (defined(style.color)) {
          style.color.evaluate(feature, polylineMaterial.color);
        }
        if (defined(style.lineWidth)) {
          polylineMaterial.width = style.lineWidth.evaluate(feature);
        }

        polyline.setMaterial(polylineMaterial);
      }
    }

    for (const collection of this._collections.filter(isPolygonCollection)) {
      const featureTableId = this._collectionFeatureTableIds.get(collection);
      for (let i = 0, il = collection.primitiveCount; i < il; i++) {
        collection.get(i, polygon);
        const feature = this.getFeature(polygon.featureId, featureTableId);

        if (defined(style.show)) {
          polygon.show = style.show.evaluate(feature);
        }
        if (defined(style.color)) {
          style.color.evaluate(feature, polygonMaterial.color);
        }

        polygon.setMaterial(polygonMaterial);
      }
    }
    this.applyShow(this.show);
  }

  /**
   * @param {Cesium3DTileset} _tileset
   * @param {FrameState} frameState
   */
  update(_tileset, frameState) {
    const tileset = this._tileset;
    const vectorProvider = tileset._scene?.vectorProvider;

    if (defined(this._model) && !this._ready) {
      const model = this._model;
      model.modelMatrix = this._tile.computedTransform;
      model.update(frameState);

      // @ts-expect-error Requires Model conversion to ES6 class.
      if (model.ready) {
        initializeVectorPrimitives(this);
        this._ready = true;
      }
    }

    Matrix4.multiplyTransformation(
      this._tile.computedTransform,
      this._modelMatrix,
      scratchTileModelMatrix,
    );

    // Only bake collections selected to render this frame (avoids duplicates).
    const isSelected =
      defined(vectorProvider) &&
      this._tile._selectedFrame === frameState.frameNumber;

    for (let i = 0; i < this._collections.length; i++) {
      const collection = this._collections[i];
      const featureLayer =
        this._collectionFeatureLayers.get(collection) ??
        this._tile._featureLayer;
      if (featureLayer?.show === false) {
        continue;
      }
      collection.blendOption = tileset._vectorBlendOption;
      Matrix4.multiplyTransformation(
        scratchTileModelMatrix,
        this._collectionLocalMatrices[i],
        collection.modelMatrix,
      );

      if (
        this._show &&
        defined(featureLayer) &&
        updateStyledPrimitives(this, collection, featureLayer, frameState)
      ) {
        continue;
      }

      if (
        !isHeightReferenceClamp(tileset._heightReference) ||
        !VectorProvider.isSupported(collection)
      ) {
        collection.update(frameState);
      } else if (isSelected) {
        // Updates pick IDs and bounds without drawing the collection in 3D.
        BufferPrimitiveCollection.prototype.update.call(collection, frameState);
        vectorProvider.markForFrame(
          collection,
          frameState.frameNumber,
          tileset._heightReference,
        );
      }
    }
  }

  /**
   * @param {Ray} _ray
   * @param {FrameState} _frameState
   * @param {Cartesian3|undefined} _result
   * @returns {Cartesian3|undefined}
   */
  pick(_ray, _frameState, _result) {
    return undefined;
  }

  /**
   * Destroys the primitives a compiled group draws this content with.
   *
   * @param {VectorPrimitiveGroup} group
   * @ignore
   */
  _removeStyledPrimitives(group) {
    const primitivesByCollection = this._styledPrimitives.get(group);
    if (!defined(primitivesByCollection)) {
      return;
    }
    destroyStyledPrimitives(primitivesByCollection);
    this._styledPrimitives.delete(group);
  }

  isDestroyed() {
    return false;
  }

  destroy() {
    const vectorProvider = this._tileset._scene?.vectorProvider;

    for (const [group, primitivesByCollection] of this._styledPrimitives) {
      destroyStyledPrimitives(primitivesByCollection);
      group._contents.delete(this);
    }
    this._styledPrimitives.clear();
    this._model?.destroy();
    this._model = undefined;
    for (const collection of this._collections) {
      vectorProvider?.remove(collection);
      collection.destroy();
    }
    this._collections.length = 0;
    return destroyObject(this);
  }

  /**
   * @param {Cesium3DTileset} tileset
   * @param {Cesium3DTile} tile
   * @param {Resource} resource
   * @param {Uint8Array} glb GLB binary produced by buildVectorGltfFromMVT
   * @returns {Promise<VectorGltf3DTileContent>}
   */
  static async fromGltf(tileset, tile, resource, glb) {
    const content = new VectorGltf3DTileContent(tileset, tile, resource);
    const modelOptions = makeModelOptions(tileset, tile, content, glb);
    const model = await Model.fromGltfAsync(modelOptions);
    // @ts-expect-error Requires Model conversion to ES6 class.
    model.show = false;
    content._model = model;
    return content;
  }

  /**
   * Creates content directly from vector geometry buffers produced by
   * buildVectorTileBuffers, skipping the glTF/Model round-trip entirely.
   * Synchronous; the content is ready immediately.
   *
   * @param {Cesium3DTileset} tileset
   * @param {Cesium3DTile} tile
   * @param {Resource} resource
   * @param {PackedVectorTile} geometry Transferable vector geometry buffers
   *   (see buildVectorTileBuffers.js).
   * @returns {VectorGltf3DTileContent}
   */
  static fromBuffers(tileset, tile, resource, geometry) {
    const content = new VectorGltf3DTileContent(tileset, tile, resource);
    content._batchTables = [
      new VectorPropertyTable(
        geometry.properties,
        geometry.propertyTypes,
        geometry.propertyBytes,
      ),
    ];

    const features = new Map();
    content._featuresByTableId.set(0, features);
    const transform = Matrix4.fromTranslation(geometry.origin);
    for (const { type, packed, name } of geometry.collections) {
      const collection =
        type === "point"
          ? BufferPointCollection.unpack(packed)
          : type === "line"
            ? BufferPolylineCollection.unpack(packed)
            : BufferPolygonCollection.unpack(packed);
      const index = content._collections.length;
      content._collections.push(collection);
      content._collectionLocalMatrices.push(transform);
      content._collectionFeatureTableIds.set(collection, 0);
      const layer = tileset._featureLayers._getByName(name);
      if (defined(layer)) {
        content._collectionFeatureLayers.set(collection, layer);
      }
      // Pick objects and live styles reference this content and its scene.
      // Reuse one feature per ID, including multi-part features.
      const primitive = new (collection._getPrimitiveClass())();
      for (let i = 0; i < collection.primitiveCount; i++) {
        collection.get(i, primitive);
        const id = primitive.featureId;
        if (id === 0xffffffff) {
          continue;
        }
        let feature = features.get(id);
        if (!defined(feature)) {
          feature = new Cesium3DTileVectorFeature(content, id, 0);
          features.set(id, feature);
        }
        feature.addPrimitiveByCollection(index, i);
        primitive.pickObject = feature;
      }
    }
    content._ready = true;
    return content;
  }

  /**
   * @param {Cesium3DTileset} tileset
   * @param {Cesium3DTile} tile
   * @param {Resource} resource
   * @param {GeoJson} geoJson
   * @returns {VectorGltf3DTileContent}
   */
  static fromGeoJson(tileset, tile, resource, geoJson) {
    const content = new VectorGltf3DTileContent(tileset, tile, resource);

    /** @type {Map<number, Cesium3DTileVectorFeature>} */
    const features = new Map();
    /** @type {Map<BufferPrimitiveCollection<BufferPrimitive>, number>} */
    const collectionIndices = new Map();

    const { properties } = createGeoJsonCollections(geoJson, {
      ellipsoid: Ellipsoid.WGS84,
      heightReference: HeightReference.NONE,
      createPickObject: (featureId, index, collection) => {
        let collectionIndex = collectionIndices.get(collection);
        if (!defined(collectionIndex)) {
          collectionIndex = content._collections.length;
          collectionIndices.set(collection, collectionIndex);
          content._collections.push(collection);
          content._collectionLocalMatrices.push(Matrix4.IDENTITY);
          content._collectionFeatureTableIds.set(collection, 0);
        }

        let feature = features.get(featureId);
        if (!defined(feature)) {
          feature = new Cesium3DTileVectorFeature(content, featureId);
          features.set(featureId, feature);
        }
        feature.addPrimitiveByCollection(collectionIndex, index);
        return feature;
      },
    });

    content._featuresByTableId.set(0, features);
    content._batchTables.push(new GeoJsonBatchTable(properties));
    content._ready = true;
    return content;
  }
}

/**
 * Read-only batch table over GeoJSON feature properties. Names are only read as
 * own keys, so no property name is treated as a batch table header field.
 *
 * @ignore
 */
class GeoJsonBatchTable {
  /**
   * @param {Array<Record<string, unknown>>} properties Properties, indexed by feature ID.
   */
  constructor(properties) {
    this._properties = properties;

    /** @type {Set<string>} */
    this._propertyIds = new Set();
    for (const featureProperties of properties) {
      for (const name of Object.keys(featureProperties)) {
        this._propertyIds.add(name);
      }
    }
  }

  get featuresLength() {
    return this._properties.length;
  }

  get batchTableByteLength() {
    return 0;
  }

  /**
   * @param {number} batchId
   * @param {string} name
   * @returns {boolean}
   */
  hasProperty(batchId, name) {
    return this._propertyIds.has(name);
  }

  /**
   * @param {number} batchId
   * @param {string[]} [results]
   * @returns {string[]}
   */
  getPropertyIds(batchId, results) {
    results = results ?? [];
    results.length = 0;
    results.push(...this._propertyIds);
    return results;
  }

  /**
   * Missing and null values read as empty strings, as in the Model path for
   * GeoJSON content.
   *
   * @param {number} batchId
   * @param {string} name
   * @returns {*}
   */
  getProperty(batchId, name) {
    if (!this._propertyIds.has(name)) {
      return undefined;
    }
    const featureProperties = this._properties[batchId];
    const value = Object.hasOwn(featureProperties, name)
      ? featureProperties[name]
      : undefined;
    return clone(value ?? "", true);
  }

  hasPropertyBySemantic() {
    return false;
  }

  /** @returns {undefined} */
  getPropertyBySemantic() {
    return undefined;
  }

  isClass() {
    return false;
  }

  isExactClass() {
    return false;
  }

  /** @returns {undefined} */
  getExactClassName() {
    return undefined;
  }
}

/**
 * @param {Cesium3DTileset} tileset
 * @param {Cesium3DTile} tile
 * @param {VectorGltf3DTileContent} content
 * @param {Uint8Array} glb
 * @returns {*}
 * @ignore
 */
function makeModelOptions(tileset, tile, content, glb) {
  return {
    gltf: glb,
    basePath: content._resource,
    cull: false,
    releaseGltfJson: true,
    opaquePass: Pass.CESIUM_3D_TILE,
    modelMatrix: tile.computedTransform,
    upAxis: tileset._modelUpAxis,
    forwardAxis: tileset._modelForwardAxis,
    incrementallyLoadTextures: false,
    content: content,
    // @ts-expect-error Requires Cesium3DTileset conversion to ES6 class.
    featureIdLabel: tileset.featureIdLabel,
    // @ts-expect-error Requires Cesium3DTileset conversion to ES6 class.
    instanceFeatureIdLabel: tileset.instanceFeatureIdLabel,
    projectTo2D: tileset._projectTo2D,
    enablePick: tileset._enablePick,
    enableDebugWireframe: tileset._enableDebugWireframe,
    enableShowOutline: false,
  };
}

/**
 * Updates the primitives that groups compiled for a feature layer draw a
 * collection with, creating them on first use.
 *
 * @param {VectorGltf3DTileContent} content
 * @param {BufferPrimitiveCollection<BufferPrimitive>} collection
 * @param {FeatureLayer} featureLayer
 * @param {FrameState} frameState
 * @returns {boolean} Whether a compiled group draws the collection in place of its default appearance.
 * @ignore
 */
function updateStyledPrimitives(content, collection, featureLayer, frameState) {
  let styled = false;
  for (const group of featureLayer._vectorPrimitiveGroups) {
    // Tile content may update before the group in a frame, so the previous frame also counts.
    if (group._updatedFrameNumber < frameState.frameNumber - 1) {
      continue;
    }

    let primitivesByCollection = content._styledPrimitives.get(group);
    if (!defined(primitivesByCollection)) {
      primitivesByCollection = new Map();
      content._styledPrimitives.set(group, primitivesByCollection);
      group._contents.add(content);
    }

    if (!primitivesByCollection.has(collection)) {
      const primitives = group._style.createPrimitives(collection);
      if (primitives.flatten().length > 0) {
        primitivesByCollection.set(collection, primitives);
      } else {
        primitives.destroy();
        primitivesByCollection.set(collection, undefined);
      }
    }

    const primitives = primitivesByCollection.get(collection);
    if (!defined(primitives)) {
      continue;
    }
    styled = true;
    if (group.show) {
      primitives.update(frameState);
    }
  }
  return styled;
}

/**
 * @param {Map<BufferPrimitiveCollection<BufferPrimitive>, VectorPrimitiveGroup|undefined>} primitivesByCollection
 * @ignore
 */
function destroyStyledPrimitives(primitivesByCollection) {
  for (const primitives of primitivesByCollection.values()) {
    primitives?.destroy();
  }
}

/**
 * @param {VectorGltf3DTileContent} content
 * @ignore
 */
function initializeVectorPrimitives(content) {
  // @ts-expect-error Requires Model conversion to ES6 class.
  const components = content._model.sceneGraph.components;

  const axisCorrection = ModelUtility.getAxisCorrectionMatrix(
    components.upAxis,
    components.forwardAxis,
    new Matrix4(),
  );

  Matrix4.multiplyTransformation(
    components.transform,
    axisCorrection,
    content._modelMatrix,
  );

  const result = createVectorTileBuffersFromModelComponents(
    content,
    components,
  );

  attachVectorCollections(content, result);
}

/**
 * @param {VectorGltf3DTileContent} content
 * @param {VectorTileResult} result
 * @ignore
 */
function attachVectorCollections(content, result) {
  content._collections = result.collections;
  content._collectionLocalMatrices = result.collectionLocalMatrices;
  content._collectionFeatureTableIds = result.collectionFeatureTableIds;
  content._featuresByTableId = result.featuresByTableId;

  const featureLayers = content._tileset._featureLayers;
  for (const [collection, name] of result.collectionNodeNames) {
    const featureLayer = featureLayers?._getByName(name);
    if (defined(featureLayer)) {
      content._collectionFeatureLayers.set(collection, featureLayer);
    }
  }
}

export default VectorGltf3DTileContent;
