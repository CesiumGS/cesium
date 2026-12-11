// Generated from the glTF JSON schemas at:
//   https://github.com/CesiumGS/glTF/tree/e68efc9086f60743c331a2c757a1ffadcdb5d532/extensions/2.1/Vendor/EXT_geospatial_crs_wkid/schema
// Do not edit; rerun `npm run generate-types -w @cesium/gltf` instead.
// See packages/gltf/README.md#generated-gltf-types.

import type { Gltf2 } from "../Gltf2.js";

/**
 * This extension declares the Coordinate Reference System (CRS) in which a glTF
 * 2.1 asset was authored. The CRS is provided as a Well-Known ID (WKID),
 * commonly an EPSG code.
 *
 * @internal
 */
export interface EXT_geospatial_crs_wkid extends Gltf2.Property {
  /**
   * The organization that defines and manages a specific CRS identifier.
   */
  authority: string;
  /**
   * An integer that identifies the CRS.
   */
  wkid: number;
  /**
   * An integer that identifies the vertical CRS if wkid identifies a horizontal
   * CRS.
   */
  vcsWkid?: number;
  /**
   * An epoch for coordinates that are referenced to a dynamic CRS such as
   * WGS 84. Expressed as a decimal year (e.g. '2019.81').
   */
  epoch?: string;
}
