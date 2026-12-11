// @ts-check

import { FixedFrameTransforms } from "@cesium/core";
import CelestialFrameTransforms from "./CelestialFrameTransforms.js";

/** @import EarthOrientationParameters from "./EarthOrientationParameters.js"; */

/**
 * Contains functions for transforming positions to various reference frames.
 *
 * @namespace Transforms
 *
 * @borrows FixedFrameTransforms.localFrameToFixedFrameGenerator as localFrameToFixedFrameGenerator
 * @borrows FixedFrameTransforms.eastNorthUpToFixedFrame as eastNorthUpToFixedFrame
 * @borrows FixedFrameTransforms.northEastDownToFixedFrame as northEastDownToFixedFrame
 * @borrows FixedFrameTransforms.northUpEastToFixedFrame as northUpEastToFixedFrame
 * @borrows FixedFrameTransforms.northWestUpToFixedFrame as northWestUpToFixedFrame
 * @borrows FixedFrameTransforms.headingPitchRollToFixedFrame as headingPitchRollToFixedFrame
 * @borrows FixedFrameTransforms.headingPitchRollQuaternion as headingPitchRollQuaternion
 * @borrows FixedFrameTransforms.fixedFrameToHeadingPitchRoll as fixedFrameToHeadingPitchRoll
 * @borrows FixedFrameTransforms.pointToWindowCoordinates as pointToWindowCoordinates
 * @borrows FixedFrameTransforms.rotationMatrixFromPositionVelocity as rotationMatrixFromPositionVelocity
 * @borrows CelestialFrameTransforms.computeIcrfToCentralBodyFixedMatrix as computeIcrfToCentralBodyFixedMatrix
 * @borrows CelestialFrameTransforms.computeTemeToPseudoFixedMatrix as computeTemeToPseudoFixedMatrix
 * @borrows CelestialFrameTransforms.preloadIcrfFixed as preloadIcrfFixed
 * @borrows CelestialFrameTransforms.computeIcrfToFixedMatrix as computeIcrfToFixedMatrix
 * @borrows CelestialFrameTransforms.computeMoonFixedToIcrfMatrix as computeMoonFixedToIcrfMatrix
 * @borrows CelestialFrameTransforms.computeIcrfToMoonFixedMatrix as computeIcrfToMoonFixedMatrix
 * @borrows CelestialFrameTransforms.computeFixedToIcrfMatrix as computeFixedToIcrfMatrix
 */
const Transforms = {
  ...FixedFrameTransforms,
};

const celestialMembers = [
  "computeIcrfToCentralBodyFixedMatrix",
  "computeTemeToPseudoFixedMatrix",
  "preloadIcrfFixed",
  "computeIcrfToFixedMatrix",
  "computeMoonFixedToIcrfMatrix",
  "computeIcrfToMoonFixedMatrix",
  "computeFixedToIcrfMatrix",
  "earthOrientationParameters",
  "iau2006XysData",
];

/**
 * The source of Earth Orientation Parameters (EOP) data, used for computing the transformation
 * between the Fixed and ICRF axes.  By default, zero values are used for all EOP values,
 * yielding a reasonable but not completely accurate representation of the ICRF axes.
 * <p>
 * This value is used by all ICRF to Fixed transformations in CesiumJS, including those done
 * internally, such as drawing entity paths in the inertial frame.
 * </p>
 *
 * @name earthOrientationParameters
 * @memberof Transforms
 * @type {EarthOrientationParameters}
 * @default EarthOrientationParameters.NONE
 *
 * @example
 * const eop = await Cesium.EarthOrientationParameters.fromUrl("Data/EOP.json");
 * Cesium.Transforms.earthOrientationParameters = eop;
 *
 * @see EarthOrientationParameters
 * @see Transforms.computeIcrfToFixedMatrix
 * @see Transforms.computeFixedToIcrfMatrix
 */

// Forward to CelestialFrameTransforms, rather than copying, so assignments such as earthOrientationParameters take effect internally.
for (const name of celestialMembers) {
  Object.defineProperty(Transforms, name, {
    enumerable: true,
    configurable: true,
    get: function () {
      return /** @type {any} */ (CelestialFrameTransforms)[name];
    },
    set: function (value) {
      /** @type {any} */ (CelestialFrameTransforms)[name] = value;
    },
  });
}

export default Transforms;
