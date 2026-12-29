// @ts-check

import {
  Cartesian2,
  Cartesian3,
  PolygonPipeline,
  Rectangle,
  ComponentDatatype,
  defined,
} from "@cesium/core";
import BufferPointCollection from "./BufferPointCollection.js";
import BufferPolylineCollection from "./BufferPolylineCollection.js";
import BufferPolygonCollection from "./BufferPolygonCollection.js";
import BufferPoint from "./BufferPoint.js";
import BufferPolyline from "./BufferPolyline.js";
import BufferPolygon from "./BufferPolygon.js";
import { analyzeVectorProperties } from "./VectorPropertyTable.js";
import WebMercatorTilingScheme from "../Core/WebMercatorTilingScheme.js";

/** @ignore */
const DEFAULT_HEIGHT = 0;

// Maximum value of a Uint32; used as sentinel for null feature IDs.
const MAX_INT_U32 = 0xffffffff;

const scratchPoint = new BufferPoint();
const scratchLine = new BufferPolyline();
const scratchPolygon = new BufferPolygon();
const scratchWorld = new Cartesian3();
const scratchLocal = new Cartesian3();
const tilingScheme = new WebMercatorTilingScheme();

/**
 * @typedef {object} VectorTilePoint
 * @property {number} x Tile-local x (0–extent)
 * @property {number} y Tile-local y (0–extent)
 * @ignore
 */

/**
 * A single decoded vector feature in tile-local coordinates.
 *
 * @typedef {object} VectorTileFeature
 * @property {"Point"|"LineString"|"Polygon"|"Unknown"} type
 * @property {Array<VectorTilePoint>|Array<Array<VectorTilePoint>>} geometry
 * @property {Object.<string, *>} [properties]
 * @ignore
 */

/**
 * @typedef {object} VectorTileLayer
 * @property {string} [name]
 * @property {number} extent
 * @property {VectorTileFeature[]} features
 * @ignore
 */

/**
 * A decoded vector tile: the common result shape produced by tile decoders
 * and consumed by {@link buildVectorTileBuffers}.
 *
 * @typedef {object} DecodedVectorTile
 * @property {VectorTileLayer[]} layers
 * @ignore
 */

/**
 * @typedef {object} PolygonRingGroup
 * @property {Array.<VectorTilePoint>} outerRing
 * @property {Array.<Array.<VectorTilePoint>>} holes
 * @ignore
 */

/**
 * @typedef {object} BuildVectorBuffersOptions
 * @property {string} [featureIdProperty] MVT property name to use as feature ID.
 * @ignore
 */

/** @import { PackedBufferPrimitiveCollection } from "./BufferPrimitiveCollection.js"; */

/**
 * @typedef {object} PackedLayerCollection
 * @property {string} name
 * @property {"point"|"line"|"polygon"} type
 * @property {PackedBufferPrimitiveCollection} packed
 * @ignore
 */

/**
 * @typedef {object} PackedVectorTile
 * @property {Cartesian3} origin
 * @property {PackedLayerCollection[]} collections
 * @property {Array<Record<string, *>>} properties
 * @property {Map<string, string>} propertyTypes
 * @property {number} propertyBytes
 * @property {string[]} layerNames
 * @ignore
 */

/**
 * Builds transferable vector geometry buffers from decoded tile-local vector
 * geometry. Each layer produces separate point/polyline/polygon buffers.
 * This is the shared geometry stage between tile decoders and
 * VectorGltf3DTileContent.fromBuffers.
 *
 * Positions go through tile-local (0–extent) → Web Mercator lon/lat → ECEF,
 * then are emitted relative to the tile-center origin (RTC) so they retain
 * enough precision as Float32.
 *
 * @param {DecodedVectorTile} decoded
 * @param {{tileX:number, tileY:number, tileZ:number}} tileCoordinates
 * @param {BuildVectorBuffersOptions} [options]
 * @returns {PackedVectorTile}
 *
 * @ignore
 */
function buildVectorTileBuffers(decoded, tileCoordinates, options) {
  const tileX = tileCoordinates.tileX;
  const tileY = tileCoordinates.tileY;
  const tileZ = tileCoordinates.tileZ;
  const featureIdProperty = options?.featureIdProperty;

  const tileRect = tilingScheme.tileXYToRectangle(tileX, tileY, tileZ);
  const tileCenter = Rectangle.center(tileRect);
  const origin = Cartesian3.fromRadians(
    tileCenter.longitude,
    tileCenter.latitude,
    0,
  );

  /** @type {PackedLayerCollection[]} */
  const collections = [];
  /** @type {Array<Record<string, *>>} */
  const properties = [];
  const layerNames = [];
  const featureIdLookup = new Map();

  for (const [layerIndex, layer] of decoded.layers.entries()) {
    const { extent, features } = layer;
    if (!features.length) {
      continue;
    }
    const name = layer.name ?? "";
    layerNames.push(name);

    // Determine capacities before allocating the native collection buffers.
    let pointCount = 0,
      lineCount = 0,
      lineVertices = 0,
      polygonCount = 0,
      polygonVertices = 0,
      holeCount = 0;
    let maxVertices = 0;
    const groupsByFeature = new Map();
    for (const feature of features) {
      if (feature.type === "Point") {
        pointCount += feature.geometry.length;
      }
      if (feature.type === "LineString") {
        for (const line of /** @type {VectorTilePoint[][]} */ (
          feature.geometry
        )) {
          if (line.length < 2) {
            continue;
          }
          lineCount++;
          lineVertices += line.length;
          maxVertices = Math.max(maxVertices, line.length);
        }
      }
      if (feature.type === "Polygon") {
        const groups = groupPolygonRings(
          /** @type {VectorTilePoint[][]} */ (feature.geometry),
        );
        groupsByFeature.set(feature, groups);
        for (const group of groups) {
          let count = group.outerRing.length;
          for (const hole of group.holes) {
            count += hole.length;
          }
          polygonCount++;
          polygonVertices += count;
          holeCount += group.holes.length;
          maxVertices = Math.max(maxVertices, count);
        }
      }
    }
    const base = {
      allowPicking: true,
      positionDatatype: ComponentDatatype.FLOAT,
    };
    const points = pointCount
      ? new BufferPointCollection({ ...base, primitiveCountMax: pointCount })
      : undefined;
    const lines = lineCount
      ? new BufferPolylineCollection({
          ...base,
          primitiveCountMax: lineCount,
          vertexCountMax: lineVertices,
        })
      : undefined;
    const polygons = polygonCount
      ? new BufferPolygonCollection({
          ...base,
          primitiveCountMax: polygonCount,
          vertexCountMax: polygonVertices,
          holeCountMax: holeCount,
          triangleCountMax: polygonVertices + 2 * holeCount - 2 * polygonCount,
        })
      : undefined;
    // Reuse storage for a single primitive, never a second tile-sized geometry.
    const scratch = new Float32Array(maxVertices * 3);
    /** @param {VectorTilePoint} point */
    function project(point) {
      return projectPoint(
        point,
        tileX,
        tileY,
        tileZ,
        extent,
        DEFAULT_HEIGHT,
        origin,
      );
    }
    /**
     * @param {VectorTilePoint} point
     * @param {number} index
     */
    function writePosition(point, index) {
      const position = project(point);
      scratch[index] = position.x;
      scratch[index + 1] = position.y;
      scratch[index + 2] = position.z;
    }
    for (const feature of features) {
      const featureId = defined(featureIdProperty)
        ? (mapFeatureIdFromProperty(
            feature,
            featureIdProperty,
            layerIndex,
            featureIdLookup,
          ) ?? MAX_INT_U32)
        : properties.length;
      if (featureId === properties.length) {
        properties.push({ ...feature.properties, _layer: name });
      }
      if (feature.type === "Point") {
        for (const point of /** @type {VectorTilePoint[]} */ (
          feature.geometry
        )) {
          points.add({ position: project(point), featureId }, scratchPoint);
        }
      } else if (feature.type === "LineString") {
        for (const line of /** @type {VectorTilePoint[][]} */ (
          feature.geometry
        )) {
          if (line.length < 2) {
            continue;
          }
          for (let i = 0; i < line.length; i++) {
            writePosition(line[i], i * 3);
          }
          lines.add(
            { positions: scratch.subarray(0, line.length * 3), featureId },
            scratchLine,
          );
        }
      } else if (feature.type === "Polygon") {
        for (const group of groupsByFeature.get(feature)) {
          const positions2D = [];
          const holes = [];
          for (const ring of [group.outerRing, ...group.holes]) {
            if (positions2D.length) {
              holes.push(positions2D.length);
            }
            for (const point of ring) {
              writePosition(point, positions2D.length * 3);
              positions2D.push(new Cartesian2(point.x, point.y));
            }
          }
          const triangles = PolygonPipeline.triangulate(
            positions2D,
            holes.length ? holes : undefined,
          );
          if (!triangles?.length) {
            continue;
          }
          polygons.add(
            {
              positions: scratch.subarray(0, positions2D.length * 3),
              holes: Uint32Array.from(holes),
              triangles: Uint32Array.from(triangles),
              featureId,
            },
            scratchPolygon,
          );
        }
      }
    }
    if (points) {
      collections.push({
        name,
        type: "point",
        packed: BufferPointCollection.pack(points),
      });
    }
    if (lines) {
      collections.push({
        name,
        type: "line",
        packed: BufferPolylineCollection.pack(lines),
      });
    }
    if (polygons?.primitiveCount) {
      collections.push({
        name,
        type: "polygon",
        packed: BufferPolygonCollection.pack(polygons),
      });
    }
  }
  return {
    origin,
    collections,
    properties,
    layerNames,
    ...analyzeVectorProperties(properties),
  };
}

/**
 * @param {VectorTileFeature} feature
 * @param {string} featureIdProperty
 * @param {number} layerIndex
 * @param {Map<string, number>} featureIdLookup
 * @returns {number|undefined}
 * @ignore
 */
function mapFeatureIdFromProperty(
  feature,
  featureIdProperty,
  layerIndex,
  featureIdLookup,
) {
  const properties = feature.properties;
  if (!defined(properties)) {
    return undefined;
  }
  const propertyValue = /** @type {*} */ (properties)[featureIdProperty];
  if (!defined(propertyValue)) {
    return undefined;
  }
  if (
    typeof propertyValue !== "string" &&
    typeof propertyValue !== "number" &&
    typeof propertyValue !== "boolean"
  ) {
    return undefined;
  }
  if (typeof propertyValue === "number" && !Number.isFinite(propertyValue)) {
    return undefined;
  }
  const mapKey = `${layerIndex}:${typeof propertyValue}:${propertyValue}`;
  let mappedFeatureId = featureIdLookup.get(mapKey);
  if (defined(mappedFeatureId)) {
    return mappedFeatureId;
  }
  mappedFeatureId = featureIdLookup.size;
  featureIdLookup.set(mapKey, mappedFeatureId);
  return mappedFeatureId;
}

/**
 * @param {VectorTilePoint[][]} rawRings
 * @returns {Array.<PolygonRingGroup>}
 * @ignore
 */
function groupPolygonRings(rawRings) {
  /** @type {Array.<PolygonRingGroup>} */
  const groups = [];
  for (const rawRing of rawRings) {
    const ring = stripClosingVertex(rawRing);
    if (ring.length < 3) {
      continue;
    }
    // Tile coordinates are y-down, so spec-compliant outer rings (clockwise
    // per the MVT spec) have non-positive signed area and holes
    // (counter-clockwise) positive — the opposite of the y-up convention.
    const area = ringSignedArea(ring);
    if (area <= 0) {
      groups.push({ outerRing: ring, holes: [] });
    } else if (groups.length > 0) {
      groups[groups.length - 1].holes.push(ring);
    }
  }
  return groups;
}

/**
 * @param {VectorTilePoint[]} ring
 * @returns {number}
 * @ignore
 */
function ringSignedArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
  }
  return area / 2;
}

/**
 * @param {VectorTilePoint[]} ring
 * @returns {VectorTilePoint[]}
 * @ignore
 */
function stripClosingVertex(ring) {
  if (
    ring.length > 1 &&
    ring[0].x === ring[ring.length - 1].x &&
    ring[0].y === ring[ring.length - 1].y
  ) {
    return ring.slice(0, ring.length - 1);
  }
  return ring;
}

/**
 * @param {VectorTilePoint} point
 * @param {number} tileX
 * @param {number} tileY
 * @param {number} tileZ
 * @param {number} extent
 * @param {number} height
 * @param {Cartesian3} origin
 * @returns {Cartesian3}
 * @ignore
 */
function projectPoint(point, tileX, tileY, tileZ, extent, height, origin) {
  const n = 2 ** tileZ;
  const u = (tileX + point.x / extent) / n;
  const v = (tileY + point.y / extent) / n;
  const lon = u * 2 * Math.PI - Math.PI;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * v)));

  Cartesian3.fromRadians(lon, lat, height, undefined, scratchWorld);
  return Cartesian3.subtract(scratchWorld, origin, scratchLocal);
}

export default buildVectorTileBuffers;
