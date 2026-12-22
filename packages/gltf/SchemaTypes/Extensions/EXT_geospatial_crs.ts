// Generated from the glTF JSON schemas at:
//   https://github.com/CesiumGS/glTF/tree/e68efc9086f60743c331a2c757a1ffadcdb5d532/extensions/2.1/Vendor/EXT_geospatial_crs/schema
// Do not edit; rerun `npm run generate-types -w @cesium/gltf` instead.
// See packages/gltf/README.md#generated-gltf-types.

import type { EXT_geospatial_crs_wkid } from "./EXT_geospatial_crs_wkid.js";
import type { Gltf2 } from "../Gltf2.js";

/**
 * This extension declares the Coordinate Reference System (CRS) in which a glTF
 * 2.1 asset was authored.
 *
 * @internal
 */
export interface EXT_geospatial_crs extends Gltf2.Property {
  /**
   * The coordinate reference system format, whose value must be defined by
   * additional extensions.
   */
  format: string;
  /**
   * JSON object with extension objects. Property names correspond to glTF
   * extension names and property values are extension-specific objects.
   */
  extensions?: EXT_geospatial_crs.Extensions;
}
/** @internal */
export namespace EXT_geospatial_crs {
  export interface Extensions extends Gltf2.Property.Extensions {
    /**
     * This extension declares the Coordinate Reference System (CRS) in which a
     * glTF 2.1 asset was authored. The CRS is provided as a Well-Known ID
     * (WKID), commonly an EPSG code. (glTF 2.1)
     */
    EXT_geospatial_crs_wkid?: EXT_geospatial_crs_wkid;
  }
}
