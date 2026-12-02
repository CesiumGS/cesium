// Generated from the glTF JSON schemas at:
//   https://github.com/CesiumGS/glTF/tree/e68efc9086f60743c331a2c757a1ffadcdb5d532/extensions/2.1/Vendor/EXT_georeference/schema
// Do not edit; rerun `npm run generate-types -w @cesium/gltf` instead.

import type { Gltf2 } from "../Gltf2.js";

/** @internal */
export namespace EXT_georeference {
  /**
   * This extension georeferences a node to the provided geographic coordinates.
   */
  export interface Node extends Gltf2.Property {
    /**
     * Longitude in degrees.
     */
    longitude: number;
    /**
     * Latitude in degrees.
     */
    latitude: number;
    /**
     * Height above (or below) the ellipsoid specified in meters.
     */
    height?: number;
  }
}
