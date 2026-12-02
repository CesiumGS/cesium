// @ts-check
import {
  Cartesian3,
  Ellipsoid,
  FixedFrameTransforms,
  Matrix3,
  Matrix4,
  RuntimeError,
  defined,
  oneTimeWarning,
} from "@cesium/core";
import { getNodeTransform } from "@cesium/gltf";
import hasExtension from "./hasExtension.js";

/** @import { EXT_georeference, Gltf2 } from "@cesium/gltf"; */

/**
 * Utilities for the draft <code>EXT_georeference</code> glTF extension, which
 * places a node's local coordinates at a longitude, latitude and height on the
 * ellipsoid of the coordinate reference system declared with
 * <code>EXT_geospatial_crs</code>.
 *
 * @see {@link https://github.com/CesiumGS/glTF/tree/3d-tiles-2.0/extensions/2.1/Vendor/EXT_georeference|EXT_georeference}
 *
 * @namespace GltfGeoreference
 *
 * @private
 */
const GltfGeoreference = {};

/**
 * The rotation from a georeferenced node's local axes to east-north-up axes.
 * <code>EXT_georeference</code> aligns the local <code>-x</code> axis with
 * east, <code>+z</code> with north and <code>+y</code> with up, following the
 * glTF convention that <code>+z</code> is forward and <code>-x</code> is right.
 * <p>
 * The draft may still change this (see CesiumGS/glTF#139), so the convention
 * is kept in this one matrix.
 * </p>
 *
 * @type {Matrix4}
 * @constant
 */
GltfGeoreference.LOCAL_TO_EAST_NORTH_UP = Object.freeze(
  Matrix4.fromRotation(
    new Matrix3(-1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0),
  ),
);

const GRS80 = Object.freeze(
  new Ellipsoid(6378137.0, 6378137.0, 6356752.314140356),
);

// The ellipsoids of the coordinate reference systems that EXT_geospatial_crs_wkid
// may declare, by authority and code.
/** @type {Record<string, Record<number, Ellipsoid>>} */
const ellipsoidsByCrs = {
  EPSG: {
    4326: Ellipsoid.WGS84, // WGS 84
    4978: Ellipsoid.WGS84, // WGS 84 geocentric
    4979: Ellipsoid.WGS84, // WGS 84 3D
    4936: GRS80, // ETRS89 geocentric
    4937: GRS80, // ETRS89 3D
    6317: GRS80, // NAD83(2011) geocentric
    6319: GRS80, // NAD83(2011) 3D
    7789: GRS80, // ITRF2014 geocentric
    7912: GRS80, // ITRF2014 3D
    9988: GRS80, // ITRF2020 geocentric
    9989: GRS80, // ITRF2020 3D
  },
  IAU_2015: {
    30100: Ellipsoid.MOON, // Moon (2015) sphere
  },
};

/**
 * Checks whether any node of a glTF uses <code>EXT_georeference</code>.
 *
 * @param {Gltf2} gltfJson The glTF JSON.
 * @returns {boolean} <code>true</code> if a node uses the extension.
 */
GltfGeoreference.isUsed = function (gltfJson) {
  const nodes = gltfJson.nodes;
  if (!defined(nodes)) {
    return false;
  }
  return nodes.some((node) => hasExtension(node, "EXT_georeference"));
};

/**
 * Gets the ellipsoid on which <code>EXT_georeference</code> places nodes: the
 * ellipsoid of the coordinate reference system that the glTF declares with
 * <code>EXT_geospatial_crs</code>.
 * <p>
 * If the glTF doesn't declare a coordinate reference system, this returns the
 * WGS 84 ellipsoid, which is the default of <code>EXT_georeference</code>.
 * If the coordinate reference system is unknown, this warns and returns the
 * fallback ellipsoid.
 * </p>
 *
 * @param {Gltf2} gltfJson The glTF JSON.
 * @param {Ellipsoid} fallbackEllipsoid The ellipsoid to use when the coordinate reference system is unknown.
 * @returns {Ellipsoid} The ellipsoid.
 */
GltfGeoreference.getEllipsoid = function (gltfJson, fallbackEllipsoid) {
  const crs = gltfJson.extensions?.EXT_geospatial_crs;
  if (!defined(crs)) {
    oneTimeWarning(
      "EXT_georeference-without-EXT_geospatial_crs",
      "A glTF uses EXT_georeference without declaring EXT_geospatial_crs, which 3D Tiles requires. Placing nodes on the WGS 84 ellipsoid.",
    );
    return Ellipsoid.WGS84;
  }

  const wkid = crs.extensions?.EXT_geospatial_crs_wkid;
  const ellipsoid = ellipsoidsByCrs[wkid?.authority]?.[wkid?.wkid];
  if (defined(ellipsoid)) {
    return ellipsoid;
  }

  const name = defined(wkid)
    ? `${wkid.authority}:${wkid.wkid}`
    : `with format "${crs.format}"`;
  oneTimeWarning(
    `EXT_georeference-unknown-crs-${name}`,
    `EXT_georeference: the ellipsoid of the coordinate reference system ${name} is unknown. Placing nodes on the tileset's ellipsoid.`,
  );
  return fallbackEllipsoid;
};

const scratchOrigin = new Cartesian3();
const scratchNodeTransform = new Matrix4();

/**
 * Gets the transform that <code>EXT_georeference</code> applies to a node:
 * from the node's local axes to east-north-up axes at the given longitude,
 * latitude and height, and from there to the ellipsoid's fixed frame.
 *
 * @param {EXT_georeference.Node} georeference The <code>EXT_georeference</code> extension object.
 * @param {Ellipsoid} ellipsoid The ellipsoid of the coordinate reference system.
 * @param {Matrix4} result The object onto which to store the result.
 * @returns {Matrix4} The modified result parameter.
 *
 * @exception {RuntimeError} EXT_georeference must define longitude and latitude.
 */
GltfGeoreference.getTransform = function (georeference, ellipsoid, result) {
  const { longitude, latitude, height } = georeference;
  if (typeof longitude !== "number" || typeof latitude !== "number") {
    throw new RuntimeError(
      "EXT_georeference must define a longitude and a latitude",
    );
  }

  // Orient the frame at the point on the surface, where its up axis is the
  // geodetic normal at the longitude and latitude, then raise it to the height
  const surfacePoint = Cartesian3.fromDegrees(
    longitude,
    latitude,
    0.0,
    ellipsoid,
    scratchOrigin,
  );
  const eastNorthUp = FixedFrameTransforms.eastNorthUpToFixedFrame(
    surfacePoint,
    ellipsoid,
    result,
  );
  const origin = Cartesian3.fromDegrees(
    longitude,
    latitude,
    height ?? 0.0,
    ellipsoid,
    scratchOrigin,
  );
  Matrix4.setTranslation(eastNorthUp, origin, eastNorthUp);
  return Matrix4.multiplyTransformation(
    eastNorthUp,
    GltfGeoreference.LOCAL_TO_EAST_NORTH_UP,
    result,
  );
};

/**
 * Gets the local transform of a node that uses <code>EXT_georeference</code>.
 * The georeference transform is applied after the node's own
 * <code>matrix</code> or <code>translation</code>, <code>rotation</code> and
 * <code>scale</code>.
 *
 * @param {Gltf2.Node} nodeJson The glTF node.
 * @param {Ellipsoid} ellipsoid The ellipsoid of the coordinate reference system.
 * @param {Matrix4} result The object onto which to store the result.
 * @returns {Matrix4} The modified result parameter.
 */
GltfGeoreference.getNodeTransform = function (nodeJson, ellipsoid, result) {
  const transform = GltfGeoreference.getTransform(
    nodeJson.extensions.EXT_georeference,
    ellipsoid,
    result,
  );
  const nodeTransform = getNodeTransform(nodeJson);
  if (!defined(nodeTransform)) {
    return transform;
  }
  return Matrix4.multiplyTransformation(
    transform,
    Matrix4.unpack(nodeTransform, 0, scratchNodeTransform),
    result,
  );
};

export default GltfGeoreference;
