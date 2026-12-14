import {
  Cartesian3,
  DeveloperError,
  Matrix3,
  Quaternion,
  defined,
} from "@cesium/core";

/** @import { Gltf2 } from "../SchemaTypes/index.js"; */

/**
 * Converts the <code>boundingVolume</code> of a glTF node using the <code>3DTILES_tileset</code>
 * extension to the box, sphere, or region bounding volume format of a 3D Tiles tileset JSON.
 * Only box, sphere, and <code>3DTILES_shape_ellipsoid_region</code> shapes are supported.
 *
 * @param {Gltf2.Node.BoundingVolume} boundingVolumeJson The glTF bounding volume, with a <code>shape</code> index and an optional <code>translation</code>, <code>rotation</code>, and <code>scale</code>. The transform is not applied to ellipsoid regions.
 * @param {Gltf2.Shape[]} shapes The <code>shapes</code> array of the glTF.
 * @returns {{box: number[]}|{sphere: number[]}|{region: number[]}} The bounding volume in tileset JSON format, with either the box center followed by its half axes, the sphere center followed by its radius, or the region west, south, east, north, minimum height, and maximum height.
 *
 * @exception {DeveloperError} Only box, sphere, and ellipsoid region shapes are supported for the bounding volume.
 *
 * @internal
 */
function constructBoundingVolumeJson(boundingVolumeJson, shapes) {
  const {
    shape,
    translation = [0, 0, 0],
    rotation,
    scale,
  } = boundingVolumeJson;
  const { box, sphere, extensions } = shapes[shape];
  if (defined(box)) {
    return constructBox(box, translation, rotation, scale);
  }
  if (defined(sphere)) {
    return constructSphere(sphere, translation, scale);
  }
  const ellipsoidRegion = extensions?.["3DTILES_shape_ellipsoid_region"];
  if (defined(ellipsoidRegion)) {
    return constructRegion(ellipsoidRegion);
  }
  throw new DeveloperError(
    "Only box, sphere, and ellipsoid region shapes are supported for the bounding volume.",
  );
}

/**
 * @param {unknown} ellipsoidRegion The <code>3DTILES_shape_ellipsoid_region</code> extension object.
 * @returns {{region: number[]}}
 *
 * @private
 */
function constructRegion(ellipsoidRegion) {
  const {
    minimumLongitude = -Math.PI,
    minimumLatitude = -Math.PI / 2.0,
    maximumLongitude = Math.PI,
    maximumLatitude = Math.PI / 2.0,
    minimumHeight,
    maximumHeight,
  } = /** @type {{minimumLongitude: (number|undefined), minimumLatitude: (number|undefined), maximumLongitude: (number|undefined), maximumLatitude: (number|undefined), minimumHeight: number, maximumHeight: number}} */ (
    ellipsoidRegion
  );
  return {
    region: [
      minimumLongitude,
      minimumLatitude,
      maximumLongitude,
      maximumLatitude,
      minimumHeight,
      maximumHeight,
    ],
  };
}

/**
 * @param {Gltf2.Shape.Box} box
 * @param {number[]} translation
 * @param {number[]|undefined} rotation
 * @param {number[]|undefined} scale
 * @returns {{box: number[]}}
 *
 * @private
 */
function constructBox(box, translation, rotation, scale) {
  // A glTF box stores its full size, while a tileset JSON box stores half axes.
  const halfAxes = Matrix3.fromScale(
    new Cartesian3(box.size[0] * 0.5, box.size[1] * 0.5, box.size[2] * 0.5),
  );
  if (defined(scale)) {
    Matrix3.multiplyByScale(
      halfAxes,
      new Cartesian3(scale[0], scale[1], scale[2]),
      halfAxes,
    );
  }
  if (defined(rotation)) {
    Matrix3.multiply(
      Matrix3.fromQuaternion(Quaternion.unpack(rotation)),
      halfAxes,
      halfAxes,
    );
  }
  return { box: Matrix3.pack(halfAxes, translation.slice(), 3) };
}

/**
 * @param {Gltf2.Shape.Sphere} sphere
 * @param {number[]} translation
 * @param {number[]|undefined} scale
 * @returns {{sphere: number[]}}
 *
 * @private
 */
function constructSphere(sphere, translation, scale) {
  let radius = sphere.radius ?? 0.5;
  if (defined(scale)) {
    // A non-uniform scale makes an ellipsoid, so the largest axis keeps it enclosed.
    radius *= Math.max(
      Math.abs(scale[0]),
      Math.abs(scale[1]),
      Math.abs(scale[2]),
    );
  }
  return { sphere: [translation[0], translation[1], translation[2], radius] };
}

export default constructBoundingVolumeJson;
