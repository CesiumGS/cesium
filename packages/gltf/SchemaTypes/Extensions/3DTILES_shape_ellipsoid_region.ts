// Generated from the glTF JSON schemas at:
//   https://github.com/CesiumGS/glTF/tree/e68efc9086f60743c331a2c757a1ffadcdb5d532/extensions/2.1/Vendor/3DTILES_shape_ellipsoid_region/schema
// Do not edit; rerun `npm run generate-types -w @cesium/gltf` instead.

import type { Gltf2 } from "../Gltf2.js";

/** @internal */
export namespace _3DTILES_shape_ellipsoid_region {
  export interface Shape extends Gltf2.Property {
    /**
     * The minimum height of the region relative to the ellipsoid's surface, in
     * meters. May be negative.
     */
    minimumHeight: number;
    /**
     * The maximum height of the region relative to the ellipsoid's surface, in
     * meters. May be negative.
     */
    maximumHeight: number;
    /**
     * The minimum latitude of the region, in radians. Must be in the range
     * [-pi/2, pi/2].
     *
     * @default -1.57079632679
     */
    minimumLatitude?: number;
    /**
     * The maximum latitude of the region, in radians. Must be in the range
     * [-pi/2, pi/2].
     *
     * @default 1.57079632679
     */
    maximumLatitude?: number;
    /**
     * The minimum longitude of the region, in radians. Minimum and maximum
     * longitude must evaluate to (0 <= abs(maximumLongitude - minimumLongitude)
     * <= 2 * pi).
     *
     * @default -3.14159265359
     */
    minimumLongitude?: number;
    /**
     * The maximum longitude of the region, in radians. Minimum and maximum
     * longitude must evaluate to (0 <= abs(maximumLongitude - minimumLongitude)
     * <= 2 * pi).
     *
     * @default 3.14159265359
     */
    maximumLongitude?: number;
  }
}
